'use client'

import React from "react"

import { useState, useRef, useEffect } from 'react'
import { Mic, Send, ChevronDown, ChevronUp, Volume2, VolumeX } from 'lucide-react'

// Utility to strip markdown and emojis for clean speech
function stripMarkdownAndEmojis(text: string): string {
  return text
    // Remove markdown bold/italic
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/_(.+?)_/g, '$1')
    // Remove markdown links [text](url)
    .replace(/\[(.+?)\]\(.+?\)/g, '$1')
    // Remove emojis (most common ones)
    .replace(/[\u{1F300}-\u{1F9FF}]/gu, '')
    .replace(/[\u{2600}-\u{26FF}]/gu, '')
    .replace(/[\u{2700}-\u{27BF}]/gu, '')
    // Clean up extra spaces
    .replace(/\s+/g, ' ')
    .trim()
}

// Utility to render markdown as React elements
function renderMarkdown(text: string): React.ReactNode {
  const parts: React.ReactNode[] = []
  let lastIndex = 0
  
  // Match **bold** text
  const boldRegex = /\*\*(.+?)\*\*/g
  let match
  
  while ((match = boldRegex.exec(text)) !== null) {
    // Add text before the match
    if (match.index > lastIndex) {
      parts.push(text.substring(lastIndex, match.index))
    }
    // Add bold text
    parts.push(<strong key={match.index}>{match[1]}</strong>)
    lastIndex = match.index + match[0].length
  }
  
  // Add remaining text
  if (lastIndex < text.length) {
    parts.push(text.substring(lastIndex))
  }
  
  return parts.length > 0 ? parts : text
}
import { getRouteEngine, setDestinationDirect, cancelNavigation } from './MapView-google'
import { hybridSearch } from '@/lib/location-google'
import { speak, isSpeechEnabled, setSpeechEnabled } from '@/lib/speech'
import {
  createPreference as createPrefFromStore,
  storePreference,
  getTemporaryPreferences,
} from '@/preferences/preferenceStore'
import { getPreferenceExplanation } from '@/preferences/preferenceEvaluator'
import { trackEvent } from '@/lib/analytics'
import { buildNavigationContext, trackStopSelection } from '@/lib/contextBuilder'
import { startProactiveMonitoring, stopProactiveMonitoring, ProactiveSuggestion, getCurrentDrivingTime } from '@/lib/proactiveMonitor'
import { getAIBrain } from '@/lib/aiBrain'

// Web Speech API types
interface SpeechRecognition extends EventTarget {
  continuous: boolean
  interimResults: boolean
  onstart: () => void
  onend: () => void
  onresult: (event: any) => void
  onerror: (event: any) => void
  start: () => void
  stop: () => void
}

export interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: Date
}

interface ChatPanelProps {
  onUserCommand?: (command: string) => void
  onDestinationSet?: (destination: { name: string; coords: [number, number] }) => void
}

export default function ChatPanel({ onUserCommand, onDestinationSet }: ChatPanelProps) {
  const [messages, setMessages] = useState<Message[]>([])
  const [inputValue, setInputValue] = useState('')
  const [isListening, setIsListening] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const [speechEnabled, setSpeechEnabledState] = useState(true)
  const [isVoiceInput, setIsVoiceInput] = useState(false) // Track if input is from voice
  const [isWakeWordActive, setIsWakeWordActive] = useState(true) // Wake word detection enabled
  const [isSpeechUnlocked, setIsSpeechUnlocked] = useState(false) // Track if TTS is unlocked
  const [isNavigating, setIsNavigating] = useState(false) // Track if actively navigating
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const recognitionRef = useRef<SpeechRecognition | null>(null)
  const wakeWordRecognitionRef = useRef<SpeechRecognition | null>(null)
  const isWakeWordRunningRef = useRef(false)
  const isNavigatingRef = useRef(false)
  const [userLocation, setUserLocation] = useState<[number, number] | null>(null)
  const [destinationHistory, setDestinationHistory] = useState<Array<{ name: string; coords: [number, number]; timestamp: Date }>>([])

  // Emit chat panel state changes
  useEffect(() => {
    const event = new CustomEvent('chatPanelStateChange', { detail: { isExpanded } })
    window.dispatchEvent(event)
  }, [isExpanded])

  // Emit chat panel state changes
  useEffect(() => {
    const event = new CustomEvent('chatPanelStateChange', { detail: { isExpanded } })
    window.dispatchEvent(event)
  }, [isExpanded])

  // Get user's current location
  useEffect(() => {
    const updateLocation = () => {
      const routeEngine = getRouteEngine()
      if (routeEngine) {
        const state = routeEngine.getState()
        // Check if navigating
        const navigating = !!state.currentRoute
        setIsNavigating(navigating)
        isNavigatingRef.current = navigating // Update ref for wake word handler
        if (state.source) {
          setUserLocation(state.source)
          return
        }
      }
      
      // Fallback to browser geolocation
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (position) => {
            setUserLocation([position.coords.longitude, position.coords.latitude])
          },
          (error) => console.warn('[ChatPanel] Geolocation error:', error)
        )
      }
    }
    
    updateLocation()
    const interval = setInterval(updateLocation, 30000) // Update every 30s
    return () => clearInterval(interval)
  }, [])

  // Initialize Web Speech API
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const SpeechRecognition =
        (window as any).SpeechRecognition ||
        (window as any).webkitSpeechRecognition
      if (SpeechRecognition) {
        const recognition = new SpeechRecognition()
        recognitionRef.current = recognition
        recognition.continuous = false
        recognition.interimResults = true

        recognition.onstart = () => {
          setIsListening(true)
          console.log('[Recognition] Main recognition started')
          // Stop wake word detection when actively using voice input
          isWakeWordRunningRef.current = false
          if (wakeWordRecognitionRef.current) {
            try {
              wakeWordRecognitionRef.current.abort()
            } catch (e) {
              // Ignore if already stopped
            }
          }
        }

        recognition.onend = () => {
          setIsListening(false)
          console.log('[Recognition] Main recognition ended')
          // Resume wake word detection after voice input ends
          if (wakeWordRecognitionRef.current && isWakeWordActive) {
            setTimeout(() => {
              isWakeWordRunningRef.current = true
              try {
                wakeWordRecognitionRef.current?.start()
                console.log('[WakeWord] Detection resumed after main recognition')
              } catch (e) {
                console.log('[WakeWord] Resume failed:', e)
                isWakeWordRunningRef.current = false
              }
            }, 2000) // Longer delay to ensure stability
          }
        }

        recognition.onresult = (event: any) => {
          let interimTranscript = ''
          let finalTranscript = ''
          
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const transcript = event.results[i][0].transcript
            if (event.results[i].isFinal) {
              finalTranscript += transcript
            } else {
              interimTranscript += transcript
            }
          }
          
          // Update input with interim or final transcript
          if (finalTranscript) {
            setInputValue(finalTranscript)
            // Auto-submit with voice flag = true
            setTimeout(() => {
              handleSubmitCommand(finalTranscript, true) // Pass true for isFromVoice
            }, 500)
          } else if (interimTranscript) {
            setInputValue(interimTranscript)
          }
        }

        recognition.onerror = (event: any) => {
          // Ignore "no-speech" - it's expected when listening but no input
          if (event.error === 'no-speech') {
            console.log('[Recognition] No speech detected, will auto-restart')
          } else {
            console.error('[v0] Speech recognition error:', event.error)
          }
          setIsListening(false)
        }
      }
      
      // Initialize wake word detection (separate continuous recognition)
      if (SpeechRecognition) {
        const wakeWordRecognition = new SpeechRecognition()
        wakeWordRecognitionRef.current = wakeWordRecognition
        wakeWordRecognition.continuous = true // Continuous listening for wake word
        wakeWordRecognition.interimResults = false
        wakeWordRecognition.lang = 'en-US'
        
        wakeWordRecognition.onstart = () => {
          isWakeWordRunningRef.current = true
          console.log('[WakeWord] Started')
        }
        
        wakeWordRecognition.onresult = (event: any) => {
          const last = event.results.length - 1
          const transcript = event.results[last][0].transcript.toLowerCase().trim()
          
          // Unlock speech synthesis as soon as we hear ANY voice (before checking wake word)
          if (!isSpeechUnlocked && typeof window !== 'undefined' && 'speechSynthesis' in window) {
            const utterance = new SpeechSynthesisUtterance('')
            utterance.volume = 0
            window.speechSynthesis.speak(utterance)
            setIsSpeechUnlocked(true)
            console.log('[Speech] TTS unlocked - voice detected')
          }
          
          console.log('[WakeWord] Heard:', transcript)
          
          // Check for wake words: mappy, mappi, mappies, mapi, etc.
          const wakeWords = ['mappy', 'mappi', 'mappies', 'mapi', 'map pi', 'map pee', 'map e', 'happy', 'nappy', 'mapping']
          const detectedWakeWord = wakeWords.find(word => transcript.includes(word))
          
          if (detectedWakeWord) {
            console.log('[WakeWord] Wake word detected! Opening chat panel...')
            
            // Check if there's a command after the wake word
            const wakeWordIndex = transcript.indexOf(detectedWakeWord)
            const commandAfterWakeWord = transcript.substring(wakeWordIndex + detectedWakeWord.length).trim()
            
            // If already listening, ignore the wake word (user is just saying it again)
            if (isListening) {
              console.log('[WakeWord] Already listening, ignoring wake word')
              return
            }
            
            // Mark wake word as stopping
            isWakeWordRunningRef.current = false
            
            // Stop wake word recognition
            if (wakeWordRecognitionRef.current) {
              try {
                wakeWordRecognitionRef.current.abort()
              } catch (e) {
                // Ignore
              }
            }
            
            // Open chat panel if not expanded (but NOT during navigation)
            if (!isExpanded && !isNavigatingRef.current) {
              setIsExpanded(true)
              console.log('[WakeWord] Opening chat panel')
            } else if (isNavigatingRef.current) {
              console.log('[WakeWord] Navigation active - keeping panel minimized')
            }
            
            // If there's a command after the wake word, process it directly
            if (commandAfterWakeWord && commandAfterWakeWord.length > 3) {
              console.log('[WakeWord] Command detected after wake word:', commandAfterWakeWord)
              // Ensure speech is unlocked before submitting command
              if (!isSpeechUnlocked && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                const unlockUtterance = new SpeechSynthesisUtterance('Ready')
                unlockUtterance.volume = 0.01
                window.speechSynthesis.speak(unlockUtterance)
                setIsSpeechUnlocked(true)
              }
              // Wait longer for panel to expand and speech to unlock, then submit the command
              setTimeout(() => {
                handleSubmitCommand(commandAfterWakeWord, true)
              }, 800)
            } else {
              // No command, just start listening
              setTimeout(() => {
                if (recognitionRef.current && !isListening) {
                  try {
                    console.log('[WakeWord] Starting voice input...')
                    recognitionRef.current.start()
                  } catch (error) {
                    console.log('[WakeWord] Recognition start failed:', error)
                  }
                }
              }, 600)
            }
          }
        }
        
        wakeWordRecognition.onerror = (event: any) => {
          console.log('[WakeWord] Error:', event.error)
          // Don't restart on 'aborted' - that means we manually stopped it
          if (event.error === 'aborted' || event.error === 'no-speech') {
            return
          }
          // Auto-restart on other errors only if should be running
          if (isWakeWordRunningRef.current) {
            setTimeout(() => {
              try {
                if (wakeWordRecognitionRef.current && isWakeWordActive && !isListening) {
                  wakeWordRecognitionRef.current.start()
                  console.log('[WakeWord] Restarted after error')
                }
              } catch (e) {
                // Ignore restart errors
              }
            }, 2000) // Longer delay to prevent rapid restarts
          }
        }
        
        wakeWordRecognition.onend = () => {
          console.log('[WakeWord] Recognition ended, shouldBeRunning:', isWakeWordRunningRef.current)
          // Auto-restart only if it should be running and main recognition isn't active
          if (isWakeWordRunningRef.current && isWakeWordActive && !isListening) {
            setTimeout(() => {
              try {
                wakeWordRecognitionRef.current?.start()
                console.log('[WakeWord] Restarted after end')
              } catch (error) {
                console.log('[WakeWord] Restart failed, will try again later')
              }
            }, 1000) // Longer delay for stability
          }
        }
        
        // Start wake word detection
        try {
          isWakeWordRunningRef.current = true
          wakeWordRecognition.start()
          console.log('[WakeWord] Detection started - say "Mappy" to activate')
        } catch (error) {
          console.error('[WakeWord] Failed to start:', error)
          isWakeWordRunningRef.current = false
        }
      }
    }
    
    // Cleanup on unmount
    return () => {
      if (wakeWordRecognitionRef.current) {
        wakeWordRecognitionRef.current.stop()
      }
    }
  }, [])

  // Auto-scroll to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const handleStartListening = () => {
    // Unlock speech synthesis on first mic button click
    if (!isSpeechUnlocked && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const utterance = new SpeechSynthesisUtterance('Hi')
      utterance.volume = 0.01 // Very quiet but not silent
      window.speechSynthesis.speak(utterance)
      setIsSpeechUnlocked(true)
      console.log('[Speech] TTS unlocked via mic button')
    }
    
    if (recognitionRef.current && !isListening) {
      setInputValue('')
      recognitionRef.current.start()
    }
  }

  const handleSubmitCommand = async (commandText: string, isFromVoice: boolean = false) => {
    if (!commandText.trim()) return

    setIsSending(true)

    // Create user message
    const userMessage: Message = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: commandText,
      timestamp: new Date(),
    }

    setMessages((prev) => [...prev, userMessage])
    setInputValue('')
    
    console.log('[ChatPanel] handleSubmitCommand - isFromVoice:', isFromVoice)
    
    // Record command in AI Brain
    const brain = getAIBrain()
    if (brain) {
      brain.recordCommand(commandText)
    }
    
    // Check if user is asking for vehicle recommendation
    const vehicleKeywords = /which (vehicle|mode|transport)|best (vehicle|mode|way)|recommend (vehicle|mode)|car or bike|bike or car|should i (take|use)/i
    if (vehicleKeywords.test(commandText)) {
      const brain = getAIBrain()
      if (brain) {
        const recommendation = brain.getRouteRecommendation()
        
        const assistantMessage: Message = {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: recommendation,
          timestamp: new Date(),
        }
        
        setMessages((prev) => [...prev, assistantMessage])
        setIsSending(false)
        return
      }
    }
    
    // Check if user is asking for place recommendations from search results
    const placeKeywords = /which (is |are )?(the )?(best|top|highest|good|better)|recommend|suggest|show me (the )?(best|top)|closest|nearest|cheapest|budget/i
    if (placeKeywords.test(commandText) && !vehicleKeywords.test(commandText)) {
      const brain = getAIBrain()
      if (brain) {
        const recommendation = brain.getSearchRecommendation(commandText)
        
        const assistantMessage: Message = {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: recommendation,
          timestamp: new Date(),
        }
        
        setMessages((prev) => [...prev, assistantMessage])
        setIsSending(false)
        return
      }
    }
    
    // Check if user wants to start navigation
    const navigationKeywords = /start (nav|route|navigation)|set (the )?route|let'?s go|take me|navigate now|begin|confirm|go to/i
    if (navigationKeywords.test(commandText)) {
      const brain = getAIBrain()
      if (brain) {
        // First check if asking for a specific place from search results
        if (/highest|best|top|closest|nearest|cheapest|budget|first|1st|2nd|3rd|\d+/i.test(commandText)) {
          const place = brain.getPlaceFromSearchResults(commandText)
          if (place) {
            // Trigger destination selection
            const event = new CustomEvent('setDestinationDirect', {
              detail: {
                lat: place.coords.lat,
                lng: place.coords.lng,
                name: place.name,
                placeId: place.placeId
              }
            })
            window.dispatchEvent(event)
            
            const assistantMessage: Message = {
              id: `assistant-${Date.now()}`,
              role: 'assistant',
              content: `Perfect! Opening transport selector for **${place.name}** 🗺️`,
              timestamp: new Date(),
            }
            
            setMessages((prev) => [...prev, assistantMessage])
            setIsSending(false)
            return
          }
        }
        
        // Check for pending navigation (from transport selector)
        const pending = brain.getPendingNavigation()
        if (pending) {
          // Import the function
          const { startNavigationWithMode } = await import('./MapView-google')
          startNavigationWithMode(pending.mode)
          
          const modeLabel = pending.mode === 'DRIVING' ? '🚗 Car' : pending.mode === 'TWO_WHEELER' ? '🏍️ Two Wheeler' : '🚶 Walking'
          
          const assistantMessage: Message = {
            id: `assistant-${Date.now()}`,
            role: 'assistant',
            content: `Perfect! Starting navigation to **${pending.destination.name}** via ${modeLabel}. 🗺️`,
            timestamp: new Date(),
          }
          
          setMessages((prev) => [...prev, assistantMessage])
          setIsSending(false)
          return
        }
        
        // If no pending navigation, this might be a direct destination request
        // Let it fall through to the Gemini API which will handle it
      }
    }

    // Call the Gemini copilot with tool calling and full conversation history
    try {
      // Convert messages to format suitable for API
      const conversationHistory = messages.map(msg => ({
        role: msg.role,
        content: msg.content,
      }))

      // Build rich navigation context for intelligent AI (with data enrichment)
      const routeEngine = getRouteEngine()
      console.log('[ChatPanel] Building context - RouteEngine:', routeEngine ? 'exists' : 'null')
      if (routeEngine) {
        const state = routeEngine.getState()
        console.log('[ChatPanel] RouteEngine state:', {
          hasCurrentRoute: !!state.currentRoute,
          destination: state.destination,
          eta: state.currentETA,
          distance: state.currentDistance
        })
      }
      
      const navigationContext = await buildNavigationContext(routeEngine, {
        drivingTimeMinutes: getCurrentDrivingTime(),
      })
      
      console.log('[ChatPanel] Navigation context:', {
        isNavigating: navigationContext.isNavigating,
        destination: navigationContext.destinationName,
        etaMinutes: navigationContext.etaMinutes
      })

      const response = await fetch('/api/assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          command: commandText,
          conversationHistory,
          navigationContext, // Rich context with enriched route data
        }),
      })

      if (!response.ok) {
        throw new Error(`API error: ${response.statusText}`)
      }

      const { toolCalls, text } = await response.json()
      console.log('[copilot] Intelligent response:', { toolCalls, text })

      // Use Gemini's intelligent response directly - it's context-aware
      const textTrimmed = typeof text === 'string' ? text.trim() : ''
      let assistantResponse = textTrimmed || 'Got it!'

      // Process tool calls with intelligent handling
      if (!toolCalls?.length && !textTrimmed) {
        console.warn('[copilot] No tool calls or text returned, falling back to legacy intent parser')
        try {
          const legacyResp = await fetch('/api/parse-intent', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ command: commandText }),
          })
          if (legacyResp.ok) {
            const parsedIntent = await legacyResp.json()
            console.log('[copilot] Legacy intent result:', parsedIntent)

            if (parsedIntent.intent === 'navigate') {
              const destination = parsedIntent.entities?.destination
              if (destination) {
                assistantResponse = `Searching for ${destination}...`
                const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || ''
                const results = await hybridSearch(destination, apiKey)
                if (results.length > 0) {
                  const selectedDest = results[0]
                  assistantResponse = `Setting route to ${selectedDest.name}`
                  setDestinationDirect(selectedDest)
                  trackEvent('navigate_command', { destination: selectedDest.name, method: 'legacy_intent' })
                } else {
                  assistantResponse = `Could not find ${destination}. Try a more specific place name.`
                }
              } else {
                assistantResponse = 'I need a destination to navigate to.'
              }
            } else if (parsedIntent.intent === 'add_stop') {
              if (!routeEngine) {
                assistantResponse = 'No active route. Please set a destination first.'
              } else {
                const category = parsedIntent.entities?.category || parsedIntent.entities?.type || 'stop'
                try {
                  const result = await routeEngine.addStop(category)
                  assistantResponse = result.message
                } catch (error) {
                  console.error('[ChatPanel] Error adding stop (legacy):', error)
                  assistantResponse = 'Failed to add stop. Please try again.'
                }
              }
            } else if (parsedIntent.intent === 'correct_route') {
              const correctionType = parsedIntent.entities?.type || 'flyover'
              try {
                const result = await routeEngine?.correctRoute(correctionType)
                assistantResponse = result?.message || 'Adjusted the route.'
              } catch (error) {
                console.error('[ChatPanel] Error correcting route (legacy):', error)
                assistantResponse = 'Failed to correct route.'
              }
            } else if (parsedIntent.intent === 'preference') {
              const avoidRule = parsedIntent.entities?.avoid
              const preferRule = parsedIntent.entities?.prefer
              if (avoidRule || preferRule) {
                const rule = avoidRule ? `avoid_${avoidRule}` : `prefer_${preferRule}`
                const pref = createPrefFromStore(rule, true)
                storePreference(pref)
                assistantResponse = `I'll ${getPreferenceExplanation(rule)} for this trip.`
              }
            }
          }
        } catch (fallbackErr) {
          console.error('[copilot] Legacy intent fallback failed:', fallbackErr)
        }
      }

      if (toolCalls?.length) {
        for (const call of toolCalls) {
          const callName = (call as any).name ?? (call as any).toolName
          const args: any = (call as any).args ?? (call as any).input ?? (call as any).parameters

          console.log('[ChatPanel] Executing intelligent tool:', callName, args)

          if (callName === 'set_destination') {
            const destination = args?.destination
            if (!destination) continue
            
            try {
              const routeType = args?.routeType || 'default'
              const viaPoints = args?.viaPoints || []
              
              const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || ''
              
              // Geocode via points if provided
              const waypoints: Array<{ name: string; location: [number, number] }> = []
              if (viaPoints.length > 0) {
                console.log('[ChatPanel] Processing via points:', viaPoints)
                for (const viaPoint of viaPoints) {
                  const viaResults = await hybridSearch(viaPoint, apiKey, userLocation || undefined)
                  if (viaResults.length > 0) {
                    waypoints.push({
                      name: viaResults[0].name,
                      location: viaResults[0].coords, // Use coords, not location
                    })
                    console.log(`[ChatPanel] Via point resolved: ${viaPoint} → ${viaResults[0].name} at [${viaResults[0].coords}]`)
                  }
                }
              }
              
              const results = await hybridSearch(destination, apiKey, userLocation || undefined)
              
              // Handle special cases: "another", "different", "go back", "previous"
              let filteredResults = results
              const routeEngine = getRouteEngine()
              const reasoning = args?.reasoning?.toLowerCase() || ''
              
              // Check if user wants to go back to previous destination
              if ((reasoning.includes('back') || reasoning.includes('previous')) && destinationHistory.length > 0) {
                console.log('[ChatPanel] User wants to go BACK to previous destination')
                const previousDest = destinationHistory[destinationHistory.length - 1]
                console.log('[ChatPanel] Returning to:', previousDest.name)
                
                // Remove from history since we're going back to it
                setDestinationHistory(prev => prev.slice(0, -1))
                
                setDestinationDirect({
                  name: previousDest.name,
                  coords: previousDest.coords,
                })
                
                assistantResponse = args?.reasoning || `Going back to ${previousDest.name}`
                trackEvent('navigate_command', {
                  destination: previousDest.name,
                  method: 'intelligent_ai',
                  reasoning: 'go_back',
                })
                continue // Skip rest of destination logic
              }
              
              // Filter out current destination and recent history if user wants "another"
              if (routeEngine && (reasoning.includes('another') || reasoning.includes('different'))) {
                const currentState = routeEngine.getState()
                const currentDestCoords = currentState.destination
                
                console.log('[ChatPanel] User wants ANOTHER location, filtering out current + recent history')
                
                // Build list of coordinates to exclude
                const excludeCoords: [number, number][] = []
                if (currentDestCoords) {
                  excludeCoords.push(currentDestCoords)
                }
                
                // Also exclude recent history (last 5 minutes)
                const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000)
                destinationHistory.forEach(h => {
                  if (h.timestamp > fiveMinutesAgo) {
                    excludeCoords.push(h.coords)
                  }
                })
                
                console.log('[ChatPanel] Excluding', excludeCoords.length, 'recent locations')
                
                // Filter out destinations within 100m of any excluded location
                filteredResults = results.filter(r => {
                  return excludeCoords.every(excludeCoord => {
                    const distance = Math.sqrt(
                      Math.pow(r.coords[0] - excludeCoord[0], 2) +
                      Math.pow(r.coords[1] - excludeCoord[1], 2)
                    ) * 111000 // rough conversion to meters
                    const isDifferent = distance > 100
                    if (!isDifferent) {
                      console.log(`[ChatPanel] Filtering out: ${r.name} (${distance.toFixed(0)}m from excluded location)`)
                    }
                    return isDifferent
                  })
                })
              }
              
              if (filteredResults.length > 0) {
                // Apply smart filtering based on user criteria
                const filters = args?.filters
                if (filters) {
                  console.log('[ChatPanel] Applying smart filters:', filters)
                  
                  // Filter by rating
                  if (filters.minRating) {
                    filteredResults = filteredResults.filter(r => 
                      r.rating && r.rating >= filters.minRating!
                    )
                    console.log(`[ChatPanel] After rating filter (≥${filters.minRating}):`, filteredResults.length)
                  }
                  
                  // Filter by open now
                  if (filters.openNow) {
                    filteredResults = filteredResults.filter(r => r.openNow === true)
                    console.log(`[ChatPanel] After openNow filter:`, filteredResults.length)
                  }
                  
                  // Filter by 24 hours
                  if (filters.open24Hours) {
                    filteredResults = filteredResults.filter(r => {
                      // Check if place has periods with all days open
                      if (r.openingHours?.periods) {
                        // 24h places typically have 1 period with open/close at same time
                        // or weekdayText containing "Open 24 hours"
                        const has24h = r.openingHours.weekdayText?.some(text => 
                          text.toLowerCase().includes('24 hours') || 
                          text.toLowerCase().includes('open 24')
                        )
                        return has24h || false
                      }
                      return false
                    })
                    console.log(`[ChatPanel] After 24-hour filter:`, filteredResults.length)
                  }
                  
                  // Filter by price level
                  if (filters.maxPrice) {
                    filteredResults = filteredResults.filter(r => 
                      r.priceLevel ? r.priceLevel <= filters.maxPrice! : true
                    )
                    console.log(`[ChatPanel] After maxPrice filter (≤${filters.maxPrice}):`, filteredResults.length)
                  }
                  
                  if (filters.minPrice) {
                    filteredResults = filteredResults.filter(r => 
                      r.priceLevel ? r.priceLevel >= filters.minPrice! : false
                    )
                    console.log(`[ChatPanel] After minPrice filter (≥${filters.minPrice}):`, filteredResults.length)
                  }
                  
                  // Sort results based on criteria
                  if (filters.sortBy === 'rating') {
                    filteredResults.sort((a, b) => {
                      const ratingA = a.rating || 0
                      const ratingB = b.rating || 0
                      // Higher rating first, then by review count
                      if (ratingA !== ratingB) return ratingB - ratingA
                      return (b.userRatingsTotal || 0) - (a.userRatingsTotal || 0)
                    })
                    console.log(`[ChatPanel] Sorted by rating (highest first)`)
                  } else if (filters.sortBy === 'price') {
                    filteredResults.sort((a, b) => {
                      const priceA = a.priceLevel || 0
                      const priceB = b.priceLevel || 0
                      return priceA - priceB // Lower price first
                    })
                    console.log(`[ChatPanel] Sorted by price (cheapest first)`)
                  }
                  // Default is distance (already sorted by hybridSearch)
                }
                
                // Check if filtering resulted in no matches
                if (filteredResults.length === 0) {
                  const filterDesc = []
                  if (filters?.minRating) filterDesc.push(`rating ≥ ${filters.minRating}`)
                  if (filters?.openNow) filterDesc.push('open now')
                  if (filters?.open24Hours) filterDesc.push('24 hours')
                  if (filters?.maxPrice) filterDesc.push(`price ≤ ${filters.maxPrice}`)
                  if (filters?.minPrice) filterDesc.push(`price ≥ ${filters.minPrice}`)
                  
                  assistantResponse = `No ${destination} found with ${filterDesc.join(', ')}. Try relaxing your criteria or searching for a different place.`
                  continue // Skip to next tool call
                }
                
                const selectedDest = filteredResults[0]
                
                console.log('[ChatPanel] Search results for:', destination)
                console.log('[ChatPanel] User location:', userLocation)
                filteredResults.slice(0, 3).forEach((r, i) => {
                  const ratingStr = r.rating ? ` ⭐${r.rating} (${r.userRatingsTotal || 0})` : ''
                  const priceStr = r.priceLevel ? ` ${'$'.repeat(r.priceLevel)}` : ''
                  const openStr = r.openNow === true ? ' 🟢' : r.openNow === false ? ' 🔴' : ''
                  console.log(`  ${i + 1}. ${r.name}${ratingStr}${priceStr}${openStr} - ${r.distance ? (r.distance / 1000).toFixed(2) + ' km' : 'no distance'}`)
                })
                console.log('[ChatPanel] Selected:', selectedDest.name)
                
                console.log('[ChatPanel] Setting destination with waypoints:', { 
                  destination: selectedDest.name,
                  waypointsCount: waypoints.length, 
                  waypoints: waypoints.map(w => w.name)
                })
                
                // Pass waypoints through setDestinationDirect - MapView will handle adding them
                setDestinationDirect({
                  ...selectedDest,
                  waypoints: waypoints.length > 0 ? waypoints : undefined
                })
                
                // Add to history if this is a new destination
                if (routeEngine) {
                  const currentState = routeEngine.getState()
                  if (currentState.destination) {
                    // Save current destination to history before changing
                    const currentDestName = 'Previous Location' // Could be enhanced to track actual names
                    setDestinationHistory(prev => [
                      ...prev,
                      { name: currentDestName, coords: currentState.destination, timestamp: new Date() }
                    ])
                  }
                }
                
                // Handle route type preferences if specified
                if (routeType !== 'default' && routeEngine && waypoints.length === 0) {
                  // Route type specified - apply preferences and recalculate
                  const prefs: any = {}
                  if (routeType === 'fastest') {
                    prefs.avoidTolls = false
                    prefs.avoidHighways = false
                  } else if (routeType === 'cheapest') {
                    prefs.avoidTolls = true
                    prefs.avoidHighways = false
                  } else if (routeType === 'scenic') {
                    prefs.avoidTolls = false
                    prefs.avoidHighways = true
                  }
                  
                  console.log('[ChatPanel] Recalculating route with preferences:', routeType, prefs)
                  // Recalculate existing route with new preferences
                  await routeEngine.recalculateRoute(prefs)
                  
                  // Re-enrich route data (POIs, tolls, traffic) for the new route
                  console.log('[ChatPanel] Re-enriching route data for new route type')
                  await buildNavigationContext(routeEngine, {
                    drivingTimeMinutes: getCurrentDrivingTime(),
                  })
                }
                
                // Build detailed response with place information
                const placeDetails: string[] = []
                
                // Add rating info
                if (selectedDest.rating) {
                  placeDetails.push(`⭐ ${selectedDest.rating}/5 rating with ${selectedDest.userRatingsTotal || 0} reviews`)
                }
                
                // Add price info
                if (selectedDest.priceLevel) {
                  const priceLabels = ['Free', 'Budget-friendly', 'Moderate', 'Upscale', 'Luxury']
                  const priceSymbols = '$'.repeat(selectedDest.priceLevel)
                  placeDetails.push(`💰 ${priceSymbols} (${priceLabels[selectedDest.priceLevel]})`)
                }
                
                // Add open/closed status
                if (selectedDest.openNow !== undefined) {
                  placeDetails.push(selectedDest.openNow ? '🟢 Open now' : '🔴 Currently closed')
                }
                
                // Don't show distance - it's straight-line, not route distance
                // The map will show actual route distance instead
                
                // Combine reasoning with place details
                let response = args?.reasoning || `Navigating to ${selectedDest.name}`
                
                // Only append details if not already in reasoning (avoid duplicates)
                const hasDetailsInReasoning = response.includes('⭐') || response.includes('💰') || response.includes('🟢')
                if (placeDetails.length > 0 && !hasDetailsInReasoning) {
                  response += `\n\n${placeDetails.join(' • ')}`
                }
                
                assistantResponse = response
                
                trackEvent('navigate_command', {
                  destination: selectedDest.name,
                  method: 'intelligent_ai',
                  reasoning: args?.reasoning,
                  routeType,
                  rating: selectedDest.rating,
                  priceLevel: selectedDest.priceLevel,
                })
              }
            } catch (error) {
              console.error('[ChatPanel] Error searching destination:', error)
            }
          } else if (callName === 'analyze_route_options') {
            // Get route alternatives and show comparison
            console.log('[ChatPanel] AI analyzing route options:', args)
            
            if (routeEngine) {
              try {
                const alternatives = await routeEngine.getRouteAlternatives()
                if (alternatives.length > 0) {
                  let comparison = '**Route Comparison:**\n\n'
                  alternatives.forEach((alt, i) => {
                    const hours = Math.floor(alt.duration / 60)
                    const mins = Math.round(alt.duration % 60)
                    const km = (alt.distance / 1000).toFixed(1)
                    comparison += `${i + 1}. **${alt.name}** (${alt.summary})\n`
                    comparison += `   ⏱️ ${hours}h ${mins}m | 📍 ${km} km`
                    if (alt.avoidsTolls) comparison += ' | 💰 Toll-free'
                    if (alt.avoidsHighways) comparison += ' | 🌳 Scenic'
                    comparison += '\n\n'
                  })
                  
                  // Add AI's reasoning
                  if (args?.explanation) {
                    comparison += `**Recommendation:** ${args.explanation}`
                  }
                  
                  assistantResponse = comparison
                } else {
                  assistantResponse = args?.explanation || 'Unable to calculate alternative routes right now.'
                }
              } catch (error) {
                console.error('[ChatPanel] Error getting alternatives:', error)
                assistantResponse = args?.explanation || 'Error comparing routes.'
              }
            } else {
              assistantResponse = 'Please set a destination first to compare routes.'
            }
            
            trackEvent('route_analysis', {
              priority: args?.prioritize,
              ai_explanation: args?.explanation,
            })
          } else if (callName === 'add_stop') {
            const category = args?.category || 'stop'
            
            // Validate that a route exists
            const hasActiveRoute = routeEngine?.getState()?.currentRoute
            if (!routeEngine || !hasActiveRoute) {
              console.warn('[ChatPanel] add_stop called with no active route')
              assistantResponse = `I can't add a stop without an active route. Let me take you there instead: "${category}"`
              
              // Re-interpret as set_destination
              console.log('[ChatPanel] Converting add_stop to set_destination')
              try {
                const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || ''
                const results = await hybridSearch(category, apiKey, userLocation || undefined)
                if (results.length > 0) {
                  setDestinationDirect(results[0])
                  assistantResponse = `Taking you to ${results[0].name}`
                }
              } catch (error) {
                console.error('[ChatPanel] Error searching for destination:', error)
                assistantResponse = `I couldn't find "${category}". Please try again with a more specific location.`
              }
              continue
            }
            
            try {
              const result = await routeEngine.addStop(category)
              
              // Track the stop for learning preferences
              if (args?.specificPlace) {
                trackStopSelection(args.specificPlace)
              }
              
              // Use Gemini's reasoning if provided
              if (args?.reasoning) {
                assistantResponse = args.reasoning
              } else {
                assistantResponse = result.message
              }
              
              trackEvent('add_stop', {
                category,
                specific_place: args?.specificPlace,
                ai_reasoning: args?.reasoning,
              })
            } catch (error) {
              console.error('[ChatPanel] Error adding stop:', error)
            }
          } else if (callName === 'suggest_break') {
            // Proactive break suggestion from AI
            console.log('[ChatPanel] AI suggesting break:', args)
            // The suggestion is already in assistantResponse from Gemini
            trackEvent('ai_proactive_break', {
              reason: args?.reason,
              suggested_pois: args?.suggestedPOIs,
            })
          } else if (callName === 'warn_traffic') {
            // Traffic warning from AI
            console.log('[ChatPanel] AI traffic warning:', args)
            trackEvent('ai_traffic_warning', {
              severity: args?.severity,
              recommendation: args?.recommendation,
            })
          } else if (callName === 'learn_from_feedback') {
            // AI learning from user feedback
            console.log('[ChatPanel] AI learning:', args)
            trackEvent('ai_learning', {
              feedback_type: args?.feedbackType,
              insight: args?.insight,
            })
          } else if (callName === 'correct_route') {
            const correctionType = args?.type || 'flyover'
            try {
              const result = await routeEngine?.correctRoute(correctionType)
              
              // Use AI's response acknowledgment
              if (args?.response) {
                assistantResponse = args.response
              }
            } catch (error) {
              console.error('[ChatPanel] Error correcting route:', error)
            }
          } else if (callName === 'cancel_navigation') {
            // Clear the route and exit navigation
            const routeEngine = getRouteEngine()
            if (routeEngine) {
              // Use the exported function to properly exit directions
              cancelNavigation()
              console.log('[ChatPanel] Navigation cancelled by AI command')
              
              // Use AI's confirmation message
              assistantResponse = args?.confirmation || 'Navigation cancelled. Route cleared.'
              
              trackEvent('navigation_cancelled', {
                method: 'ai_voice_command',
              })
            } else {
              assistantResponse = 'No active navigation to cancel.'
            }
          } else if (callName === 'set_preference') {
            const avoidRule = args?.avoid
            const preferRule = args?.prefer
            const isPermanent = args?.isPermanent || false
            
            if (avoidRule || preferRule) {
              const rule = avoidRule ? `avoid_${avoidRule}` : `prefer_${preferRule}`
              const pref = createPrefFromStore(rule, !isPermanent) // default to temporary
              storePreference(pref)
              
              // Use Gemini's explanation of impact
              if (args?.impact) {
                assistantResponse = args.impact
              }
              
              trackEvent('preference_set', {
                rule,
                is_permanent: isPermanent,
                ai_impact_explanation: args?.impact,
              })
              
              // Recalculate route with preference
              if (routeEngine) {
                const preferences: any = {}
                if (avoidRule?.toLowerCase().includes('toll')) {
                  preferences.avoidTolls = true
                }
                if (avoidRule?.toLowerCase().includes('highway')) {
                  preferences.avoidHighways = true
                }
                await routeEngine.recalculateRoute(preferences)
              }
            }
          } else if (callName === 'explain_route_intelligence') {
            // Gemini's intelligent route explanation
            console.log('[ChatPanel] AI explaining route:', args)
            
            // Add the insights to the response so user sees the answer
            if (args?.insights) {
              assistantResponse += `\n\n${args.insights}`
            }
            
            trackEvent('ai_route_explanation', {
              aspect: args?.aspect,
              insights: args?.insights,
            })
          }

        }
      }

      const assistantMessage: Message = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: assistantResponse,
        timestamp: new Date(),
      }

      setMessages((prev) => [...prev, assistantMessage])

      // Capture voice flag from parameter (not state)
      const shouldAutoListen = isFromVoice
      
      console.log('[ChatPanel] Speaking response, shouldAutoListen:', shouldAutoListen, 'isFromVoice:', isFromVoice)

      // Speak the assistant response (clean version without markdown/emojis)
      if (speechEnabled) {
        const cleanText = stripMarkdownAndEmojis(assistantResponse)
        
        // Speak with auto-listen callback (like Gemini/ChatGPT)
        speak(cleanText, { 
          rate: 1, 
          pitch: 1,
          onEnd: shouldAutoListen ? () => {
            // Start listening when speech ends (Gemini-style)
            console.log('[ChatPanel] onEnd callback triggered, hasRecognition:', !!recognitionRef.current)
            
            // Stop wake word first
            isWakeWordRunningRef.current = false
            if (wakeWordRecognitionRef.current) {
              try {
                wakeWordRecognitionRef.current.abort()
              } catch (e) {
                // Ignore
              }
            }
            
            // Start main recognition after a delay
            setTimeout(() => {
              if (recognitionRef.current) {
                console.log('[ChatPanel] Attempting to start recognition...')
                try {
                  recognitionRef.current.start()
                  console.log('[ChatPanel] Recognition started successfully')
                } catch (error) {
                  console.error('[ChatPanel] Recognition start error:', error)
                }
              }
            }, 300)
          } : undefined
        })
      }

      onUserCommand?.(commandText)
    } catch (error) {
      console.error('[v0] Error calling intent parser:', error)
      
      const errorContent = 'Sorry, I had trouble understanding that. Please try again.'
      const errorMessage: Message = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: errorContent,
        timestamp: new Date(),
      }
      setMessages((prev) => [...prev, errorMessage])
      
      const shouldAutoListen = isFromVoice

      // Speak the error message (clean version)
      if (speechEnabled) {
        const cleanText = stripMarkdownAndEmojis(errorContent)
        
        speak(cleanText, { 
          rate: 1, 
          pitch: 1,
          onEnd: shouldAutoListen ? () => {
            if (recognitionRef.current) {
              try {
                recognitionRef.current.start()
              } catch (error) {
                console.log('[ChatPanel] Recognition error:', error)
              }
            }
          } : undefined
        })
      }
    } finally {
      setIsSending(false)
    }
  }

  const handleSendClick = () => {
    handleSubmitCommand(inputValue, false) // Text input, not voice
  }

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && inputValue.trim()) {
      e.preventDefault()
      handleSubmitCommand(inputValue)
    }
  }

  return (
    <div className={`absolute bottom-0 left-0 right-0 mx-auto max-w-md bg-card text-card-foreground rounded-t-lg shadow-2xl border border-b-0 border-border flex flex-col transition-all duration-300 ease-out ${
      isExpanded ? 'h-96' : 'h-14'
    }`}>
      {/* Header with collapse/expand button */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border">
        <h3 className="text-sm font-semibold">Navigation Assistant</h3>
        <div className="flex items-center gap-1">
          {isExpanded && (
            <button
              onClick={() => {
                setSpeechEnabledState(!speechEnabled)
                setSpeechEnabled(!speechEnabled)
              }}
              className="p-1 hover:bg-secondary rounded transition-colors"
              aria-label={speechEnabled ? 'Disable voice' : 'Enable voice'}
            >
              {speechEnabled ? <Volume2 size={20} /> : <VolumeX size={20} />}
            </button>
          )}
          <button
            onClick={() => setIsExpanded(!isExpanded)}
            className="p-1 hover:bg-secondary rounded transition-colors"
            aria-label={isExpanded ? 'Collapse chat' : 'Expand chat'}
          >
            {isExpanded ? <ChevronDown size={20} /> : <ChevronUp size={20} />}
          </button>
        </div>
      </div>

      {/* Messages Container - only visible when expanded */}
      {isExpanded && (
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.length === 0 ? (
            <div className="flex items-center justify-center h-full text-muted-foreground text-sm text-center">
              <p>Start by typing a command or use the microphone button.</p>
            </div>
          ) : (
            <>
              {messages.map((message) => (
                <div
                  key={message.id}
                  className={`flex ${
                    message.role === 'user' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  <div
                    className={`max-w-xs px-3 py-2 rounded-lg text-sm ${
                      message.role === 'user'
                        ? 'bg-primary text-primary-foreground rounded-br-none'
                        : 'bg-muted text-muted-foreground rounded-bl-none'
                    }`}
                  >
                    {message.role === 'assistant' ? renderMarkdown(message.content) : message.content}
                  </div>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </>
          )}
        </div>
      )}

      {/* Input Area - only visible when expanded */}
      {isExpanded && (
        <div className="border-t border-border p-3 space-y-2">
          <div className="flex gap-2">
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyPress={handleKeyPress}
              placeholder="Type command or say 'Go'..."
              className="flex-1 px-3 py-2 rounded-lg bg-background border border-input text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary text-sm"
              disabled={isSending}
            />
            <button
              onClick={handleSendClick}
              disabled={!inputValue.trim() || isSending}
              className="p-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
              aria-label="Send command"
            >
              <Send size={20} />
            </button>
          </div>

          <button
            onClick={handleStartListening}
            disabled={isListening || isSending}
            className={`w-full py-2 rounded-lg font-medium text-sm transition-colors flex items-center justify-center gap-2 ${
              isListening
                ? 'bg-destructive text-destructive-foreground'
                : 'bg-secondary text-secondary-foreground hover:bg-secondary/90'
            } disabled:opacity-50`}
            aria-label="Start voice command"
          >
            <Mic size={18} />
            {isListening ? 'Listening...' : 'Voice Command'}
          </button>
        </div>
      )}
    </div>
  )
}

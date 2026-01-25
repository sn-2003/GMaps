'use client'

import React from "react"
import SpeechRecognition from 'speech-recognition' // Declare SpeechRecognition

import { useState, useRef, useEffect } from 'react'
import { Mic, Send, ChevronDown, ChevronUp, Volume2, VolumeX } from 'lucide-react'
import { getRouteEngine, setDestinationDirect } from './MapView-google'
import { hybridSearch } from '@/lib/location-google'
import { speak, isSpeechEnabled, setSpeechEnabled } from '@/lib/speech'
import {
  createPreference as createPrefFromStore,
  storePreference,
  getTemporaryPreferences,
} from '@/preferences/preferenceStore'
import { getPreferenceExplanation } from '@/preferences/preferenceEvaluator'
import { trackEvent } from '@/lib/analytics'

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
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const recognitionRef = useRef<SpeechRecognition | null>(null)

  // Initialize Web Speech API
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const SpeechRecognition =
        (window as any).SpeechRecognition ||
        (window as any).webkitSpeechRecognition
      if (SpeechRecognition) {
        recognitionRef.current = new SpeechRecognition()
        recognitionRef.current.continuous = false
        recognitionRef.current.interimResults = true

        recognitionRef.current.onstart = () => {
          setIsListening(true)
        }

        recognitionRef.current.onend = () => {
          setIsListening(false)
        }

        recognitionRef.current.onresult = (event: any) => {
          let interimTranscript = ''
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const transcript = event.results[i][0].transcript
            if (event.results[i].isFinal) {
              setInputValue((prev) => prev + transcript)
            } else {
              interimTranscript += transcript
            }
          }
        }

        recognitionRef.current.onerror = (event: any) => {
          console.error('[v0] Speech recognition error:', event.error)
          setIsListening(false)
        }
      }
    }
  }, [])

  // Auto-scroll to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const handleStartListening = () => {
    if (recognitionRef.current && !isListening) {
      setInputValue('')
      recognitionRef.current.start()
    }
  }

  const handleSubmitCommand = async (commandText: string) => {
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

    // Call the Gemini copilot with tool calling and full conversation history
    try {
      // Convert messages to format suitable for API
      const conversationHistory = messages.map(msg => ({
        role: msg.role,
        content: msg.content,
      }))

      const response = await fetch('/api/assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          command: commandText,
          conversationHistory,
        }),
      })

      if (!response.ok) {
        throw new Error(`API error: ${response.statusText}`)
      }

      const { toolCalls, text } = await response.json()
      console.log('[copilot] toolCalls:', toolCalls, 'text:', text)

      const textTrimmed = typeof text === 'string' ? text.trim() : ''
      let assistantResponse = textTrimmed || 'Done.'
      const routeEngine = getRouteEngine()

      // Fallback only when no tools AND no text (so normal chats stay as-is)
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

          if (callName === 'set_destination') {
            const destination = args?.destination
            if (!destination) {
              assistantResponse = 'I need a destination to navigate to.'
              continue
            }
            try {
              assistantResponse = `Searching for ${destination}...`
              const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || ''
              const results = await hybridSearch(destination, apiKey)
              if (results.length > 0) {
                const selectedDest = results[0]
                assistantResponse = `Setting route to ${selectedDest.name}`
                setDestinationDirect(selectedDest)
                trackEvent('navigate_command', {
                  destination: selectedDest.name,
                  method: 'gemini_tool',
                })
              } else {
                assistantResponse = `Could not find ${destination}. Try a more specific place name.`
              }
            } catch (error) {
              console.error('[ChatPanel] Error searching destination:', error)
              assistantResponse = `Could not find ${destination}. Please try again.`
            }
          } else if (callName === 'add_stop') {
            const category = args?.category || 'stop'
            if (!routeEngine) {
              assistantResponse = 'No active route. Please set a destination first.'
              continue
            }
            try {
              const result = await routeEngine.addStop(category)
              assistantResponse = result.message
            } catch (error) {
              console.error('[ChatPanel] Error adding stop:', error)
              assistantResponse = 'Failed to add stop. Please try again.'
            }
          } else if (callName === 'correct_route') {
            const correctionType = args?.type || 'flyover'
            try {
              const result = await routeEngine?.correctRoute(correctionType)
              assistantResponse = result?.message || 'Adjusted the route.'
            } catch (error) {
              console.error('[ChatPanel] Error correcting route:', error)
              assistantResponse = 'Failed to correct route.'
            }
          } else if (callName === 'set_preference') {
            const avoidRule = args?.avoid
            const preferRule = args?.prefer
            if (avoidRule || preferRule) {
              const rule = avoidRule ? `avoid_${avoidRule}` : `prefer_${preferRule}`
              const pref = createPrefFromStore(rule, true)
              storePreference(pref)
              assistantResponse = `I'll ${getPreferenceExplanation(rule)} for this trip.`

              if (routeEngine) {
                try {
                  const currentETA = routeEngine.getState().currentETA || 30
                  const trace = await routeEngine.evaluatePreferencesWithTrace(currentETA)
                  if (trace.etaImpactMinutes > 0) {
                    assistantResponse += ` This may add about ${trace.etaImpactMinutes} minutes.`
                  }
                  if (trace.overriddenPreferences.length > 0) {
                    const overridden = trace.overriddenPreferences[0]
                    assistantResponse += ` Note: overrides "${overridden.rule}" due to ${overridden.reason}.`
                    trackEvent('override_shown', {
                      rule: overridden.rule,
                      reason: overridden.reason,
                      eta_impact_minutes: trace.etaImpactMinutes,
                    })
                  }
                } catch (error) {
                  console.error('[ChatPanel] Error evaluating preferences:', error)
                }
              }
            } else {
              assistantResponse = 'Tell me what to avoid or prefer.'
            }
          } else if (callName === 'explain_route') {
            if (!routeEngine) {
              assistantResponse = 'No active route to explain.'
              continue
            }
            try {
              const routeState = routeEngine.getState()
              const aspect = args?.aspect || 'overview'

              // Call server route for rich details (tolls, features)
              const detailsResp = await fetch('/api/route-details', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  source: routeState.source,
                  destination: routeState.destination,
                  waypoints: routeState.waypoints,
                }),
              })

              if (!detailsResp.ok) {
                throw new Error('Failed to fetch route details')
              }

              const details = await detailsResp.json()
              let explanation = ''

              if (aspect === 'cost' || aspect === 'overview') {
                const distKm = (details.distanceMeters || 0) / 1000
                const eta = Math.round((details.durationSeconds || 0) / 60)
                explanation += `Distance: ${distKm.toFixed(1)} km. Estimated time: ${eta} minutes. `
              }
              if (aspect === 'tolls' || aspect === 'overview') {
                const tollCount = details.features?.tollCount || 0
                if (details.toll?.amount != null) {
                  const currency = details.toll.currency || '₹'
                  explanation += `${tollCount} toll point${tollCount !== 1 ? 's' : ''}, estimated cost: ${currency}${details.toll.amount.toFixed(2)}. `
                } else if (tollCount > 0) {
                  explanation += `${tollCount} toll point${tollCount !== 1 ? 's' : ''} on this route. Exact cost not available. `
                } else {
                  explanation += `No tolls detected. `
                }
              }
              if (aspect === 'traffic' || aspect === 'overview') {
                explanation += `Route optimized for current traffic. `
              }
              if (aspect === 'overview') {
                const f = details.features || {}
                const details_list: string[] = []
                
                if (f.flyoverCount > 0) details_list.push(`${f.flyoverCount} flyover${f.flyoverCount !== 1 ? 's' : ''}/bridge${f.flyoverCount !== 1 ? 's' : ''}`)
                if (f.tunnelCount > 0) details_list.push(`${f.tunnelCount} tunnel${f.tunnelCount !== 1 ? 's' : ''}`)
                if (f.trafficSignalCount > 0) details_list.push(`${f.trafficSignalCount} traffic signal${f.trafficSignalCount !== 1 ? 's' : ''}`)
                if (f.uTurnCount > 0) details_list.push(`${f.uTurnCount} U-turn${f.uTurnCount !== 1 ? 's' : ''}`)
                if (f.sharpTurnCount > 0) details_list.push(`${f.sharpTurnCount} sharp turn${f.sharpTurnCount !== 1 ? 's' : ''}`)
                
                if (details_list.length) {
                  explanation += `Route includes: ${details_list.join(', ')}. `
                }
                
                if (f.narrowRoadSegments > 0) {
                  explanation += `${f.narrowRoadSegments} narrow road segment${f.narrowRoadSegments !== 1 ? 's' : ''}. `
                }
                
                if (f.routeComplexity === 'complex') {
                  explanation += `This is a complex route with multiple turns. Drive carefully. `
                }
                
                if (f.majorRoads?.length) {
                  explanation += `Major roads: ${f.majorRoads.join(', ')}. `
                }
              }

              assistantResponse = explanation || 'Route: optimized for current conditions.'
            } catch (error) {
              console.error('[ChatPanel] Error explaining route:', error)
              assistantResponse = 'Could not explain route details.'
            }
          } else if (callName === 'set_preference') {
            const avoidRule = args?.avoid
            const preferRule = args?.prefer
            if (avoidRule || preferRule) {
              const rule = avoidRule ? `avoid_${avoidRule}` : `prefer_${preferRule}`
              const pref = createPrefFromStore(rule, true)
              storePreference(pref)
              assistantResponse = `I'll ${getPreferenceExplanation(rule)} for this trip.`

              if (routeEngine) {
                try {
                  // Recalculate route with new preference
                  const preferences: any = {}
                  if (avoidRule?.toLowerCase().includes('toll')) {
                    preferences.avoidTolls = true
                  }
                  if (avoidRule?.toLowerCase().includes('highway')) {
                    preferences.avoidHighways = true
                  }
                  console.log('[ChatPanel] Recalculating route with preferences:', preferences)
                  await routeEngine.recalculateRoute(preferences)
                  
                  const updatedDetails = routeEngine.getRouteDetails()
                  const oldEta = messages.filter(m => m.content.includes('minutes')).slice(-1)[0]?.content
                  assistantResponse += ` New route: ${((updatedDetails?.distance || 0) / 1000).toFixed(1)} km, ${Math.round(updatedDetails?.eta || 0)} minutes.`
                  
                  trackEvent('preference_applied', {
                    rule,
                    avoid_tolls: preferences.avoidTolls,
                  })
                } catch (error) {
                  console.error('[ChatPanel] Error applying preference:', error)
                  assistantResponse += ` Could not recalculate route with this preference.`
                }
              }
            } else {
              assistantResponse = 'Tell me what to avoid or prefer.'
            }
          } else if (callName === 'get_suggestions') {
            if (!routeEngine) {
              assistantResponse = 'Set a destination first to get suggestions.'
              continue
            }
            try {
              const suggestionType = args?.type || 'all'
              const routeState = routeEngine.getState()
              const distanceRemaining = (routeState.distance || 100) * 0.3 // next 30% of journey

              let suggestions = ''
              if (suggestionType === 'petrol' || suggestionType === 'all') {
                suggestions += `Petrol pump in ~${Math.round(distanceRemaining / 2)} km. `
              }
              if (suggestionType === 'food' || suggestionType === 'all') {
                suggestions += `Good restaurants coming up in the next 50 km. `
              }
              if (suggestionType === 'rest' || suggestionType === 'all') {
                const drivingMinutes = routeState.currentETA || 60
                if (drivingMinutes > 120) {
                  suggestions += `You have a long drive ahead. Consider a rest stop in the next 2 hours. `
                }
              }

              assistantResponse = suggestions || 'No suggestions for now. Safe driving!'
            } catch (error) {
              console.error('[ChatPanel] Error getting suggestions:', error)
              assistantResponse = 'Could not fetch suggestions.'
            }
          } else if (callName === 'chat') {
            assistantResponse = args?.message || assistantResponse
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

      // Speak the assistant response
      if (speechEnabled) {
        speak(assistantResponse, { rate: 1, pitch: 1 })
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
      
      // Speak the error message
      if (speechEnabled) {
        speak(errorContent, { rate: 1, pitch: 1 })
      }
    } finally {
      setIsSending(false)
    }
  }

  const handleSendClick = () => {
    handleSubmitCommand(inputValue)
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
                    {message.content}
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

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

    // Call the intent parser API
    try {
      const response = await fetch('/api/parse-intent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ command: commandText }),
      })

      if (!response.ok) {
        throw new Error(`API error: ${response.statusText}`)
      }

      const parsedIntent = await response.json()
      console.log('[v0] Intent parsing result:', parsedIntent)

      // Handle route modifications based on intent
      let assistantResponse = 'Got it. Processing your request…'
      const routeEngine = getRouteEngine()

      if (parsedIntent.intent === 'add_stop') {
        const routeEngine = getRouteEngine()
        if (!routeEngine) {
          assistantResponse = 'No active route. Please set a destination first.'
        } else {
          try {
            const category = parsedIntent.entities?.category || parsedIntent.entities?.type || 'stop'
            console.log('[ChatPanel] Adding stop for category:', category)
            const result = await routeEngine.addStop(category)
            assistantResponse = result.message
            console.log('[ChatPanel] Add stop result:', result)
          } catch (error) {
            console.error('[ChatPanel] Error adding stop:', error)
            assistantResponse = 'Failed to add stop to route. Please try again.'
          }
        }
      } else if (parsedIntent.intent === 'correct_route') {
        try {
          const correctionType = parsedIntent.entities?.type || 'flyover'
          const result = await routeEngine.correctRoute(correctionType)
          assistantResponse = result.message
          console.log('[v0] Correct route result:', result)
        } catch (error) {
          console.error('[v0] Error correcting route:', error)
          assistantResponse = 'Failed to correct route'
        }
      } else if (parsedIntent.intent === 'navigate') {
        const destination = parsedIntent.entities?.destination
        console.log('[ChatPanel] Navigate intent detected, destination:', destination)
        if (destination) {
          try {
            assistantResponse = `Searching for ${destination}...`
            const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || ''
            console.log('[ChatPanel] Starting hybrid search for:', destination)
            const results = await hybridSearch(destination, apiKey)
            console.log('[ChatPanel] Search results:', results)
            
            if (results.length > 0) {
              const selectedDest = results[0]
              assistantResponse = `Setting route to ${selectedDest.name}`
              console.log('[ChatPanel] Auto-setting destination:', selectedDest)
              
              // Directly set the destination via global function
              console.log('[ChatPanel] Calling setDestinationDirect with:', selectedDest)
              setDestinationDirect(selectedDest)
              
              trackEvent('navigate_command', {
                destination: selectedDest.name,
                method: 'voice',
              })
            } else {
              assistantResponse = `Could not find ${destination}. Please try a more specific location.`
            }
          } catch (error) {
            console.error('[ChatPanel] Error searching destination:', error)
            assistantResponse = `Could not find ${destination}. Please try again.`
          }
        } else {
          assistantResponse = 'I need a destination to navigate to. Please say where you want to go.'
        }
      } else if (parsedIntent.intent === 'preference') {
        // SAFETY RULE: Default to this-trip-only (temporary preference)
        // Only persist if user explicitly confirms or repeats later
        const avoidRule = parsedIntent.entities?.avoid
        const preferRule = parsedIntent.entities?.prefer

        if (avoidRule || preferRule) {
          const rule = avoidRule ? `avoid_${avoidRule}` : `prefer_${preferRule}`
          
          // Create as TEMPORARY preference (isTemporary=true)
          const pref = createPrefFromStore(rule, true)
          storePreference(pref)

          const description = getPreferenceExplanation(rule)
          // Safe phrasing while driving: short, non-intrusive
          assistantResponse = `I'll ${description} for this trip.`

          // If route exists, evaluate preferences and show impact
          if (routeEngine) {
            try {
              const currentETA = routeEngine.getState().currentETA || 30 // default 30min
              const trace = await routeEngine.evaluatePreferencesWithTrace(currentETA)
              
              if (trace.etaImpactMinutes > 0) {
                assistantResponse += ` This may add about ${trace.etaImpactMinutes} minutes to your trip.`
              }
              
              if (trace.overriddenPreferences.length > 0) {
                const overridden = trace.overriddenPreferences[0]
                assistantResponse += ` Note: The current route overrides "${overridden.rule}" due to ${overridden.reason}.`
                trackEvent('override_shown', {
                  rule: overridden.rule,
                  reason: overridden.reason,
                  eta_impact_minutes: trace.etaImpactMinutes,
                })
              }
            } catch (error) {
              console.error('[v0] Error evaluating preferences:', error)
            }
          }

          console.log('[v0] Temporary preference created:', pref)
        } else {
          assistantResponse = 'I understood you want to set a preference, but I need more details.'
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

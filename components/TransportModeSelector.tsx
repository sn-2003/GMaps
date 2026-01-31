'use client'

import { useState, useEffect } from 'react'
import { Car, Bike, PersonStanding, X, ArrowUpDown } from 'lucide-react'
import { getAIBrain } from '@/lib/aiBrain'
interface TransportMode {
  mode: 'DRIVING' | 'TWO_WHEELER' | 'WALKING'
  icon: any
  label: string
  duration?: string
  distance?: string
  loading?: boolean
}

interface TransportModeSelectorProps {
  origin: [number, number]
  destination: [number, number]
  originName: string
  destinationName: string
  onStartNavigation: (mode: 'DRIVING' | 'TWO_WHEELER' | 'WALKING') => void
  onModeChange?: (mode: 'DRIVING' | 'TWO_WHEELER' | 'WALKING') => void
  onClose: () => void
  onSwap?: () => void
}

export default function TransportModeSelector({
  origin,
  destination,
  originName,
  destinationName,
  onStartNavigation,
  onModeChange,
  onClose,
  onSwap,
}: TransportModeSelectorProps) {
  const [selectedMode, setSelectedMode] = useState<'DRIVING' | 'TWO_WHEELER' | 'WALKING'>('DRIVING')
  const [modes, setModes] = useState<TransportMode[]>([
    { mode: 'DRIVING', icon: Car, label: 'Car', loading: true },
    { mode: 'TWO_WHEELER', icon: Bike, label: 'Two Wheeler', loading: true },
    { mode: 'WALKING', icon: PersonStanding, label: 'Walk', loading: true },
  ])

  // Trigger initial preview when component mounts
  useEffect(() => {
    if (onModeChange) {
      onModeChange(selectedMode)
    }
    // Set initial pending navigation in AI Brain
    const brain = getAIBrain()
    if (brain) {
      brain.setPendingNavigation({ name: destinationName, coords: destination }, selectedMode)
    }
  }, []) // Only run on mount

  useEffect(() => {
    // Fetch route estimates for each mode
    const fetchRouteEstimates = async () => {
      for (const mode of modes) {
        try {
          const directionsService = new google.maps.DirectionsService()
          // Two-wheeler uses DRIVING mode (follows same roads as cars)
          const travelMode = mode.mode === 'TWO_WHEELER' 
            ? google.maps.TravelMode.DRIVING 
            : google.maps.TravelMode[mode.mode as 'DRIVING' | 'WALKING']
          
          const result = await directionsService.route({
            origin: { lat: origin[1], lng: origin[0] },
            destination: { lat: destination[1], lng: destination[0] },
            travelMode: travelMode,
          })

          if (result.routes && result.routes.length > 0) {
            const route = result.routes[0]
            const leg = route.legs[0]
            
            setModes(prevModes =>
              prevModes.map(m =>
                m.mode === mode.mode
                  ? {
                      ...m,
                      duration: leg.duration?.text || 'N/A',
                      distance: leg.distance?.text || 'N/A',
                      loading: false,
                    }
                  : m
              )
            )
          }
        } catch (error) {
          console.error(`[TransportModeSelector] Error fetching ${mode.mode}:`, error)
          setModes(prevModes =>
            prevModes.map(m =>
              m.mode === mode.mode
                ? { ...m, duration: 'N/A', distance: 'N/A', loading: false }
                : m
            )
          )
        }
      }
    }

    fetchRouteEstimates()
  }, [origin, destination])
  
  // Update AI Brain when route options are available
  useEffect(() => {
    const allLoaded = modes.every(m => !m.loading)
    if (allLoaded) {
      const brain = getAIBrain()
      if (brain) {
        const routeOptions = modes.map(m => ({
          mode: m.mode,
          duration: m.duration || 'N/A',
          distance: m.distance || 'N/A'
        }))
        brain.setRouteOptions(routeOptions)
      }
    }
  }, [modes])

  const handleModeSelect = (mode: 'DRIVING' | 'TWO_WHEELER' | 'WALKING') => {
    setSelectedMode(mode)
    if (onModeChange) {
      onModeChange(mode)
    }
  }

  const handleStartNavigation = () => {
    onStartNavigation(selectedMode)
  }

  return (
    <div className="absolute top-0 left-0 right-0 z-40 bg-background shadow-lg">
      {/* Header with origin/destination */}
      <div className="border-b border-border">
        <div className="flex items-center p-3">
          <button
            onClick={onClose}
            className="mr-3 p-2 hover:bg-accent rounded-full transition-colors"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m15 18-6-6 6-6"/>
            </svg>
          </button>

          <div className="flex-1 space-y-1">
            {/* Origin */}
            <div className="flex items-center gap-2 px-3 py-2 bg-muted/30 rounded-lg">
              <div className="w-2.5 h-2.5 rounded-full bg-blue-500 flex-shrink-0"></div>
              <span className="text-sm text-foreground truncate flex-1">{originName}</span>
            </div>
            
            {/* Destination */}
            <div className="flex items-center gap-2 px-3 py-2 bg-muted/30 rounded-lg">
              <div className="w-2.5 h-2.5 rounded-full bg-red-500 flex-shrink-0"></div>
              <span className="text-sm text-foreground truncate flex-1">{destinationName}</span>
            </div>
          </div>

          {onSwap && (
            <button
              onClick={onSwap}
              className="ml-3 p-2 hover:bg-accent rounded-full transition-colors"
              title="Swap origin and destination"
            >
              <ArrowUpDown size={20} className="text-muted-foreground" />
            </button>
          )}

          <button
            onClick={onClose}
            className="ml-2 p-2 hover:bg-accent rounded-full transition-colors"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/>
            </svg>
          </button>
        </div>
      </div>

      {/* Horizontal Transport Mode Tabs */}
      <div className="flex items-center overflow-x-auto border-b border-border bg-background">
        {modes.map((mode) => {
          const Icon = mode.icon
          const isSelected = selectedMode === mode.mode
          
          return (
            <button
              key={mode.mode}
              onClick={() => !mode.loading && handleModeSelect(mode.mode)}
              disabled={mode.loading}
              className={`flex-1 min-w-[100px] flex flex-col items-center gap-1 py-3 px-2 border-b-2 transition-all ${
                isSelected
                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/30'
                  : 'border-transparent hover:bg-accent'
              } disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              <Icon
                size={24}
                className={isSelected ? 'text-blue-500' : 'text-muted-foreground'}
              />
              {mode.loading ? (
                <div className="flex items-center gap-1">
                  <div className="w-1 h-1 bg-muted-foreground rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></div>
                  <div className="w-1 h-1 bg-muted-foreground rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></div>
                  <div className="w-1 h-1 bg-muted-foreground rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></div>
                </div>
              ) : (
                <span className={`text-sm font-medium ${isSelected ? 'text-blue-600 dark:text-blue-400' : 'text-foreground'}`}>
                  {mode.duration}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* Route Details and Start Button */}
      <div className="p-4 border-b border-border bg-background">
        <div className="space-y-3">
          {/* Selected Route Info */}
          {(() => {
            const selectedModeData = modes.find(m => m.mode === selectedMode)
            if (!selectedModeData || selectedModeData.loading) {
              return (
                <div className="flex items-center justify-center py-2 text-muted-foreground">
                  <div className="flex items-center gap-2">
                    <div className="w-1 h-1 bg-muted-foreground rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></div>
                    <div className="w-1 h-1 bg-muted-foreground rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></div>
                    <div className="w-1 h-1 bg-muted-foreground rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></div>
                    <span className="ml-2 text-sm">Loading route...</span>
                  </div>
                </div>
              )
            }
            
            return (
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">
                    {selectedModeData.duration}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {selectedModeData.distance}
                  </div>
                </div>
                <div className="text-sm text-muted-foreground">
                  Fastest route
                </div>
              </div>
            )
          })()}

          {/* Start Navigation Button */}
          <button
            onClick={handleStartNavigation}
            disabled={modes.find(m => m.mode === selectedMode)?.loading}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 px-4 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>
            </svg>
            <span>Start</span>
          </button>
        </div>
      </div>
    </div>
  )
}

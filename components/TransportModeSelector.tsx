'use client'

import { useState, useEffect } from 'react'
import { Car, Bike, PersonStanding, X, ArrowUpDown } from 'lucide-react'
import { getAIBrain } from '@/lib/aiBrain'
import LocationSearchScreen from './LocationSearchScreen'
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
  onLocationUpdate?: (type: 'origin' | 'destination', location: { name: string; coords: [number, number] }) => void
  userLocation?: [number, number]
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
  onLocationUpdate,
  userLocation,
}: TransportModeSelectorProps) {
  const [selectedMode, setSelectedMode] = useState<'DRIVING' | 'TWO_WHEELER' | 'WALKING'>('DRIVING')
  const [editingField, setEditingField] = useState<'origin' | 'destination' | null>(null)
  const [modes, setModes] = useState<TransportMode[]>([
    { mode: 'DRIVING', icon: Car, label: 'Car', loading: true },
    { mode: 'TWO_WHEELER', icon: Bike, label: 'Two Wheeler', loading: true },
    { mode: 'WALKING', icon: PersonStanding, label: 'Walk', loading: true },
  ])

  const handleLocationSelect = (location: { name: string; coords: [number, number] }) => {
    if (onLocationUpdate && editingField) {
      onLocationUpdate(editingField, location)
    }
    setEditingField(null)
  }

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
    <>
      {/* Location Search Screen Overlay */}
      {editingField && (
        <LocationSearchScreen
          type={editingField}
          currentValue={editingField === 'origin' ? originName : destinationName}
          userLocation={userLocation}
          onSelect={handleLocationSelect}
          onBack={() => setEditingField(null)}
        />
      )}

      {/* Transport Mode Selector */}
      <div className="absolute bottom-0 left-0 right-0 z-50 bg-white rounded-t-3xl shadow-2xl">
        {/* Drag handle */}
        <div className="flex justify-center pt-3 pb-2">
          <div className="w-12 h-1.5 bg-gray-300 rounded-full" />
        </div>

        {/* Header with origin/destination */}
        <div className="border-b border-gray-100">
          <div className="flex items-center px-3 py-2">
            <button
              onClick={onClose}
              className="mr-2 w-10 h-10 rounded-full bg-gray-100 hover:bg-gray-200 active:bg-gray-300 flex items-center justify-center transition-colors"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m15 18-6-6 6-6"/>
              </svg>
            </button>

            <div className="flex-1 space-y-2">
              {/* Origin */}
              <button
                onClick={() => setEditingField('origin')}
                className="w-full flex items-center gap-3 px-3 py-2 bg-gray-50 rounded-xl hover:bg-gray-100 active:bg-gray-200 transition-colors text-left"
              >
                <div className="w-3 h-3 rounded-full bg-blue-500 flex-shrink-0"></div>
                <span className="text-sm text-gray-900 font-medium truncate flex-1">{originName}</span>
              </button>
              
              {/* Destination */}
              <button
                onClick={() => setEditingField('destination')}
                className="w-full flex items-center gap-3 px-3 py-2 bg-gray-50 rounded-xl hover:bg-gray-100 active:bg-gray-200 transition-colors text-left"
              >
                <div className="w-3 h-3 rounded-full bg-red-500 flex-shrink-0"></div>
                <span className="text-sm text-gray-900 font-semibold truncate flex-1">{destinationName}</span>
              </button>
            </div>

            {onSwap && (
              <button
                onClick={onSwap}
                className="ml-2 w-10 h-10 rounded-full bg-gray-100 hover:bg-gray-200 active:bg-gray-300 flex items-center justify-center transition-colors"
                title="Swap origin and destination"
              >
                <ArrowUpDown size={20} className="text-gray-600" />
              </button>
            )}
          </div>
        </div>

      {/* Horizontal Transport Mode Tabs */}
      <div className="flex items-center border-b border-gray-100 bg-white">
        {modes.map((mode) => {
          const Icon = mode.icon
          const isSelected = selectedMode === mode.mode
          
          return (
            <button
              key={mode.mode}
              onClick={() => !mode.loading && handleModeSelect(mode.mode)}
              disabled={mode.loading}
              className={`flex-1 flex flex-col items-center gap-2 py-4 border-b-4 transition-all ${
                isSelected
                  ? 'border-blue-500 bg-blue-50'
                  : 'border-transparent active:bg-gray-50'
              } disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              <Icon
                size={28}
                className={isSelected ? 'text-blue-500' : 'text-gray-400'}
              />
              {mode.loading ? (
                <div className="flex items-center gap-1">
                  <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></div>
                  <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></div>
                  <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></div>
                </div>
              ) : (
                <span className={`text-sm font-semibold ${isSelected ? 'text-blue-600' : 'text-gray-600'}`}>
                  {mode.duration}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* Route Details and Start Button */}
      <div className="px-5 py-4 bg-white">
        <div className="space-y-4">
          {/* Selected Route Info */}
          {(() => {
            const selectedModeData = modes.find(m => m.mode === selectedMode)
            if (!selectedModeData || selectedModeData.loading) {
              return (
                <div className="flex items-center justify-center py-4 text-gray-400">
                  <div className="flex items-center gap-2">
                    <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></div>
                    <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></div>
                    <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></div>
                    <span className="ml-2 text-sm">Loading route...</span>
                  </div>
                </div>
              )
            }
            
            return (
              <div className="flex items-center justify-between py-2">
                <div>
                  <div className="text-4xl font-bold text-blue-600">
                    {selectedModeData.duration}
                  </div>
                  <div className="text-base text-gray-600 mt-1">
                    {selectedModeData.distance} • Fastest route
                  </div>
                </div>
              </div>
            )
          })()}

          {/* Start Navigation Button */}
          <button
            onClick={handleStartNavigation}
            disabled={modes.find(m => m.mode === selectedMode)?.loading}
            className="w-full bg-blue-500 hover:bg-blue-600 active:bg-blue-700 text-white font-bold py-4 px-6 rounded-full transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-lg shadow-lg"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>
            </svg>
            <span>Start</span>
          </button>
        </div>
      </div>
    </div>
    </>
  )
}

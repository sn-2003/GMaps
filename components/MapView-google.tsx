'use client'

import { useEffect, useRef, useCallback, useState } from 'react'
import { Loader, MapPin } from 'lucide-react'
import { getUserLocation, coordsToMapbox } from '@/lib/location-google'
import { RouteEngine } from '@/services/routeEngine-google'
import DestinationSelector from './DestinationSelector'
import TurnByTurnPanel from '@/components/TurnByTurnPanel'
import { trackEvent } from '@/lib/analytics'
import { startProactiveMonitoring, stopProactiveMonitoring, ProactiveSuggestion } from '@/lib/proactiveMonitor'
import { speak } from '@/lib/speech'

interface Destination {
  name: string
  coords: [number, number]
}

// Global reference to RouteEngine for cross-component access
let globalRouteEngine: RouteEngine | null = null
let googleMapsLoaded = false
let onDestinationSetCallback: ((dest: { name: string; coords: [number, number] }) => void) | null = null

export function getRouteEngine(): RouteEngine | null {
  return globalRouteEngine
}

export function setMapCenter(coords: [number, number], zoom: number = 12) {
  if (globalRouteEngine?.map) {
    globalRouteEngine.map.setCenter({ lat: coords[1], lng: coords[0] })
    globalRouteEngine.map.setZoom(zoom)
  }
}

export function setDestinationCallback(callback: (dest: { name: string; coords: [number, number] }) => void) {
  onDestinationSetCallback = callback
}

export function setDestinationDirect(dest: { name: string; coords: [number, number] }) {
  console.log('[MapView] setDestinationDirect called with:', dest)
  // Directly set the destination on the MapView component instance
  // We need to find a way to update destCoords state
  // Since we can't access state from here, we'll dispatch a custom event
  const event = new CustomEvent('setDestinationDirect', { detail: dest })
  window.dispatchEvent(event)
}

export default function MapView() {
  const mapContainer = useRef<HTMLDivElement>(null)
  const map = useRef<google.maps.Map | null>(null)
  const currentLocationMarker = useRef<google.maps.Marker | null>(null)
  const poiMarkers = useRef<google.maps.Marker[]>([]) // POI markers from Places API
  const [sourceCoords, setSourceCoords] = useState<[number, number] | null>(null)
  const [destCoords, setDestCoords] = useState<[number, number] | null>(null)
  const [isLoadingLocation, setIsLoadingLocation] = useState(true)
  const [locationError, setLocationError] = useState<string | null>(null)
  const [isRecenteringLocation, setIsRecenteringLocation] = useState(false)
  const [currentETA, setCurrentETA] = useState<number | null>(null)
  const [currentDistance, setCurrentDistance] = useState<number | null>(null)
  const [steps, setSteps] = useState<any[]>([])
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(0)
  const [isRouteActive, setIsRouteActive] = useState(false)
  const [isMapLoaded, setIsMapLoaded] = useState(false)

  // Listen for direct destination setting from ChatPanel
  useEffect(() => {
    const handleSetDestinationDirect = (event: Event) => {
      const customEvent = event as CustomEvent
      const dest = customEvent.detail as { name: string; coords: [number, number] }
      console.log('[MapView] Received setDestinationDirect event:', dest)
      setDestCoords(dest.coords)
    }

    window.addEventListener('setDestinationDirect', handleSetDestinationDirect)
    return () => window.removeEventListener('setDestinationDirect', handleSetDestinationDirect)
  }, [])

  // Get user location on mount
  useEffect(() => {
    const initLocation = async () => {
      try {
        setIsLoadingLocation(true)
        const location = await getUserLocation()
        const coords = coordsToMapbox(location.coords)
        setSourceCoords(coords)
        setLocationError(null)
        console.log('[MapView] User location obtained:', coords)
      } catch (error) {
        const errorMsg =
          error instanceof Error ? error.message : 'Failed to get location'
        setLocationError(errorMsg)
        console.error('[MapView] Location error:', errorMsg)
      } finally {
        setIsLoadingLocation(false)
      }
    }

    initLocation()
  }, [])

  // Initialize Google Maps when source location is ready
  useEffect(() => {
    if (!mapContainer.current || !sourceCoords || isMapLoaded) return

    const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
    if (!apiKey) {
      console.error('[MapView] Google Maps API key is not configured.')
      setLocationError('Google Maps API key not configured.')
      return
    }

    const initMap = async () => {
      try {
        if (!googleMapsLoaded) {
          // Load Google Maps script dynamically
          const script = document.createElement('script')
          script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=places,geometry&v=weekly`
          script.async = true
          script.defer = true
          
          await new Promise<void>((resolve, reject) => {
            script.onload = () => {
              googleMapsLoaded = true
              resolve()
            }
            script.onerror = reject
            document.head.appendChild(script)
          })
        }

        map.current = new google.maps.Map(mapContainer.current!, {
          center: { lat: sourceCoords[1], lng: sourceCoords[0] },
          zoom: 14,
          mapTypeControl: false,
          fullscreenControl: false,
          streetViewControl: false,
          zoomControl: true,
        })

        console.log('[MapView] Google Maps initialized')
        setIsMapLoaded(true)

        // Add glowing current location marker
        addGlowingMarker(sourceCoords)
      } catch (error) {
        console.error('[MapView] Error initializing Google Maps:', error)
        setLocationError('Failed to initialize map.')
      }
    }

    initMap()
  }, [sourceCoords, isMapLoaded])

  // Draw route when destination is selected
  useEffect(() => {
    if (!map.current || !sourceCoords || !destCoords || !isMapLoaded) return

    const drawRouteAndInit = async () => {
      try {
        console.log('[MapView] Drawing route...')
        setIsRouteActive(true)
        trackEvent('route_started', {
          source: { lng: sourceCoords[0], lat: sourceCoords[1] },
          destination: { lng: destCoords[0], lat: destCoords[1] },
        })

        // Initialize RouteEngine with ETA callback
        const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || ''
        globalRouteEngine = new RouteEngine(
          map.current!,
          sourceCoords,
          destCoords,
          apiKey,
          (eta, distance) => {
            setCurrentETA(eta)
            setCurrentDistance(distance)
          },
          (newSteps, idx) => {
            setSteps(newSteps)
            setCurrentStepIndex(idx)
          }
        )
        console.log('[MapView] RouteEngine initialized')
        
        // Start intelligent proactive monitoring
        startProactiveMonitoring(
          globalRouteEngine,
          (suggestion: ProactiveSuggestion) => {
            console.log('[MapView] Proactive suggestion:', suggestion)
            
            // Speak the suggestion
            speak(suggestion.message)
            
            // Show visual notification (could be a toast)
            console.log(`[AI Copilot - ${suggestion.priority}]: ${suggestion.message}`)
            
            trackEvent('proactive_suggestion', {
              type: suggestion.type,
              priority: suggestion.priority,
              message: suggestion.message,
            })
          },
          120000 // Check every 2 minutes
        )
        
        console.log('[MapView] Proactive AI monitoring started')
      } catch (error) {
        console.error('[MapView] Error drawing route:', error)
        setIsRouteActive(false)
      }
    }

    drawRouteAndInit()

    return () => {
      if (globalRouteEngine) {
        globalRouteEngine.stopETAUpdates()
        stopProactiveMonitoring()
        console.log('[MapView] Stopped proactive monitoring')
      }
    }
  }, [sourceCoords, destCoords, isMapLoaded])

  const handleDestinationSelect = (dest: { name: string; coords: [number, number] }) => {
    setDestCoords(dest.coords)
    console.log('[MapView] Destination selected:', dest.name, dest.coords)
    if (onDestinationSetCallback) {
      onDestinationSetCallback(dest)
    }
  }

  const handleRecenterLocation = async () => {
    setIsRecenteringLocation(true)
    try {
      const location = await getUserLocation()
      const coords = coordsToMapbox(location.coords)
      setSourceCoords(coords)
      
      if (map.current) {
        map.current.panTo({ lat: coords[1], lng: coords[0] })
        map.current.setZoom(14)
        addGlowingMarker(coords)
      }
    } catch (error) {
      console.error('[MapView] Error recentering location:', error)
    } finally {
      setIsRecenteringLocation(false)
    }
  }

  const addGlowingMarker = (coords: [number, number]) => {
    if (!map.current) return

    if (currentLocationMarker.current) {
      currentLocationMarker.current.setMap(null)
    }

    currentLocationMarker.current = new google.maps.Marker({
      position: { lat: coords[1], lng: coords[0] },
      map: map.current,
      icon: {
        path: google.maps.SymbolPath.CIRCLE,
        scale: 10,
        fillColor: '#4285F4',
        fillOpacity: 1,
        strokeColor: '#ffffff',
        strokeWeight: 3,
      },
      zIndex: 1000,
    })

    console.log('[MapView] Glowing marker added')
  }
  
  // Function to display POI markers from enriched route data
  const displayPOIMarkers = (pois: Array<{ name: string; location: [number, number]; type: string; rating: number; openNow: boolean }>) => {
    if (!map.current) return
    
    // Clear existing POI markers
    poiMarkers.current.forEach(marker => marker.setMap(null))
    poiMarkers.current = []
    
    console.log(`[MapView] Displaying ${pois.length} POI markers`)
    
    // Add new POI markers
    pois.forEach(poi => {
      const marker = new google.maps.Marker({
        position: { lat: poi.location[1], lng: poi.location[0] },
        map: map.current!,
        title: `${poi.name} (${poi.rating.toFixed(1)}⭐)`,
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: 8,
          fillColor: poi.type === 'gas_station' ? '#FFA500' : poi.type === 'restaurant' ? '#FF4444' : '#4285F4',
          fillOpacity: 0.8,
          strokeColor: '#ffffff',
          strokeWeight: 2,
        },
        zIndex: 100,
      })
      
      // Add info window
      const infoWindow = new google.maps.InfoWindow({
        content: `
          <div style="padding: 8px; max-width: 200px;">
            <h3 style="margin: 0 0 4px 0; font-size: 14px; font-weight: 600;">${poi.name}</h3>
            <p style="margin: 0; font-size: 12px; color: #666;">
              ⭐ ${poi.rating.toFixed(1)} | ${poi.openNow ? '🟢 Open' : '🔴 Closed'}
            </p>
            <p style="margin: 4px 0 0 0; font-size: 11px; color: #888;">
              ${poi.type.replace('_', ' ')}
            </p>
          </div>
        `,
      })
      
      marker.addListener('click', () => {
        infoWindow.open(map.current!, marker)
      })
      
      poiMarkers.current.push(marker)
    })
  }
  
  // Expose displayPOIMarkers globally for ChatPanel to call
  useEffect(() => {
    ;(window as any).displayPOIMarkers = displayPOIMarkers
    return () => {
      delete (window as any).displayPOIMarkers
    }
  }, [])

  const handleExitDirections = () => {
    setDestCoords(null)
    setCurrentETA(null)
    setCurrentDistance(null)
    setIsRouteActive(false)

    if (globalRouteEngine) {
      globalRouteEngine.stopETAUpdates()
      globalRouteEngine.clearRoute()
      globalRouteEngine = null
    }

    console.log('[MapView] Directions exited')
    trackEvent('route_ended', {
      eta_minutes: currentETA ? Math.round(currentETA) : null,
      distance_km: currentDistance ? Number((currentDistance / 1000).toFixed(1)) : null,
    })
  }

  return (
    <div className="relative w-full h-full">
      <div ref={mapContainer} className="w-full h-full" />

      {/* Search bar */}
      {!isLoadingLocation && (
        <div className="absolute top-4 left-4 right-4 z-30 flex gap-2">
          <div className="flex-1 max-w-sm">
            <DestinationSelector
              onDestinationSelect={handleDestinationSelect}
              isLoading={false}
              userLocation={sourceCoords || undefined}
            />
          </div>
        </div>
      )}

      {/* Current location button */}
      {!isLoadingLocation && sourceCoords && (
        <button
          onClick={handleRecenterLocation}
          disabled={isRecenteringLocation}
          className="absolute bottom-24 right-4 z-30 flex items-center justify-center w-12 h-12 bg-white border border-gray-200 rounded-lg shadow-lg hover:shadow-xl transition-all disabled:opacity-50"
          aria-label="Current location"
        >
          {isRecenteringLocation ? (
            <Loader size={20} className="text-gray-600 animate-spin" />
          ) : (
            <MapPin size={20} className="text-gray-600" />
          )}
        </button>
      )}

      {/* Loading state */}
      {isLoadingLocation && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/20 z-40">
          <div className="bg-card rounded-lg shadow-xl p-6 flex flex-col items-center gap-3">
            <Loader size={24} className="text-primary animate-spin" />
            <p className="text-sm font-medium">Getting your location...</p>
          </div>
        </div>
      )}

      {/* Location error */}
      {locationError && !isLoadingLocation && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/20 z-40">
          <div className="bg-card rounded-lg shadow-xl p-6 flex flex-col items-center gap-4 max-w-sm mx-4">
            <MapPin size={32} className="text-destructive" />
            <div className="text-center">
              <h3 className="text-lg font-semibold mb-2">Location Access Required</h3>
              <p className="text-sm text-muted-foreground">{locationError}</p>
            </div>
            <button
              onClick={async () => {
                setLocationError(null)
                setIsLoadingLocation(true)
                try {
                  const location = await getUserLocation()
                  const coords = coordsToMapbox(location.coords)
                  setSourceCoords(coords)
                  setLocationError(null)
                } catch (error) {
                  const errorMsg =
                    error instanceof Error ? error.message : 'Failed to get location'
                  setLocationError(errorMsg)
                } finally {
                  setIsLoadingLocation(false)
                }
              }}
              className="px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors"
            >
              Try Again
            </button>
          </div>
        </div>
      )}

      {/* ETA Display */}
      {currentETA && currentDistance && (
        <div className="absolute top-20 left-4 z-30 bg-card border border-border rounded-lg shadow-lg px-4 py-2">
          <div className="flex items-center gap-3">
            <div>
              <p className="text-xs text-muted-foreground">ETA</p>
              <p className="text-lg font-bold">{Math.round(currentETA)} min</p>
            </div>
            <div className="h-8 w-px bg-border" />
            <div>
              <p className="text-xs text-muted-foreground">Distance</p>
              <p className="text-lg font-bold">{(currentDistance / 1000).toFixed(1)} km</p>
            </div>
          </div>
        </div>
      )}

      {/* Turn-by-turn panel */}
      {isRouteActive && steps.length > 0 && (
        <TurnByTurnPanel steps={steps} currentIndex={currentStepIndex} />
      )}

      {/* Exit button */}
      {isRouteActive && (
        <button
          onClick={handleExitDirections}
          className="absolute top-20 right-4 z-30 px-3 py-2 bg-red-500 hover:bg-red-600 text-white rounded-lg shadow-lg transition-all font-medium text-sm flex items-center gap-2 active:scale-95"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
          Exit
        </button>
      )}
    </div>
  )
}

'use client'

import { useEffect, useRef, useCallback, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import '@/styles/marker-glow.css'
import { drawRoute } from '@/services/mapbox'
import { RouteEngine } from '@/services/routeEngine'
import { getUserLocation, coordsToMapbox } from '@/lib/location'
import DestinationSelector from './DestinationSelector'
import TurnByTurnPanel from '@/components/TurnByTurnPanel'
import { Loader, MapPin } from 'lucide-react'
import { trackEvent } from '@/lib/analytics'

interface Destination {
  name: string
  coords: [number, number]
}

// Global reference to RouteEngine for cross-component access
let globalRouteEngine: RouteEngine | null = null

export function getRouteEngine(): RouteEngine | null {
  return globalRouteEngine
}

export function setMapCenter(coords: [number, number], zoom: number = 12) {
  if (globalRouteEngine?.map) {
    globalRouteEngine.map.flyTo({ center: coords, zoom })
  }
}

export default function MapView() {
  const mapContainer = useRef<HTMLDivElement>(null)
  const map = useRef<mapboxgl.Map | null>(null)
  const currentLocationMarker = useRef<mapboxgl.Marker | null>(null)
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

  // Get user location on mount
  useEffect(() => {
    const initLocation = async () => {
      try {
        setIsLoadingLocation(true)
        const location = await getUserLocation()
        const coords = coordsToMapbox(location.coords)
        setSourceCoords(coords)
        setLocationError(null)
        console.log('[v0] User location obtained:', coords)
      } catch (error) {
        const errorMsg =
          error instanceof Error ? error.message : 'Failed to get location'
        setLocationError(errorMsg)
        console.error('[v0] Location error:', errorMsg)
        // Show error to user instead of fallback - let them choose to retry or enter manually
        setIsLoadingLocation(false)
      } finally {
        if (!locationError) {
          setIsLoadingLocation(false)
        }
      }
    }

    initLocation()
  }, [])

  // Initialize map when source location is ready
  useEffect(() => {
    if (!mapContainer.current || !sourceCoords) return

    const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
    if (!token) {
      console.error(
        '[v0] Mapbox token is not configured. Please add NEXT_PUBLIC_MAPBOX_TOKEN to your environment variables.'
      )
      mapContainer.current.innerHTML =
        '<div style="display: flex; align-items: center; justify-content: center; height: 100%; font-size: 14px; color: #666;">Mapbox token not configured. Please add NEXT_PUBLIC_MAPBOX_TOKEN.</div>'
      return
    }

    mapboxgl.accessToken = token

    map.current = new mapboxgl.Map({
      container: mapContainer.current,
      style: 'mapbox://styles/mapbox/streets-v12',
      center: sourceCoords,
      zoom: 14,
      // Bias map toward Indian region
      renderWorldCopies: false,
      // Disable telemetry to prevent ERR_BLOCKED_BY_CLIENT errors
      trackResize: true,
      trackUserResources: false,
    })

    map.current.on('load', () => {
      console.log('[v0] Map initialized at user location')
      
      // Add glowing current location marker
      if (sourceCoords) {
        addGlowingMarker(sourceCoords)
      }
    })

    return () => {
      if (map.current) {
        map.current.remove()
        globalRouteEngine = null
      }
    }
  }, [sourceCoords])

  // Draw route when destination is selected
  useEffect(() => {
    if (!map.current || !sourceCoords || !destCoords) return

    const drawRouteAndInit = async () => {
      try {
        await drawRoute(map.current!, sourceCoords, destCoords)
        console.log('[v0] Route drawn successfully')
        setIsRouteActive(true)
        trackEvent('route_started', {
          source: { lng: sourceCoords[0], lat: sourceCoords[1] },
          destination: { lng: destCoords[0], lat: destCoords[1] },
        })

        // Initialize RouteEngine with ETA callback
        globalRouteEngine = new RouteEngine(
          map.current!,
          sourceCoords,
          destCoords,
          process.env.NEXT_PUBLIC_MAPBOX_TOKEN || '',
          (eta, distance) => {
            setCurrentETA(eta)
            setCurrentDistance(distance)
          },
          (newSteps, idx) => {
            setSteps(newSteps)
            setCurrentStepIndex(idx)
          }
        )
        console.log('[v0] RouteEngine initialized with live ETA updates')
      } catch (error) {
        console.error('[v0] Error drawing route:', error)
        setIsRouteActive(false)
      }
    }

    drawRouteAndInit()

    // Cleanup on unmount
    return () => {
      if (globalRouteEngine) {
        globalRouteEngine.stopETAUpdates()
      }
    }
  }, [sourceCoords, destCoords])

  const handleDestinationSelect = (dest: { name: string; coords: [number, number] }) => {
    setDestCoords(dest.coords)
    console.log('[v0] Destination selected:', dest.name, dest.coords)
  }

  const handleRecenterLocation = async () => {
    setIsRecenteringLocation(true)
    try {
      const location = await getUserLocation()
      const coords = coordsToMapbox(location.coords)
      setSourceCoords(coords)
      
      if (map.current) {
        map.current.flyTo({
          center: coords,
          zoom: 14,
          duration: 1000,
        })
        
        // Update glowing marker position
        addGlowingMarker(coords)
      }
    } catch (error) {
      console.error('[v0] Error recentering location:', error)
    } finally {
      setIsRecenteringLocation(false)
    }
  }

  const addGlowingMarker = (coords: [number, number]) => {
    if (!map.current) return

    // Remove existing marker if present
    if (currentLocationMarker.current) {
      currentLocationMarker.current.remove()
    }

    // Create glowing marker element
    const el = document.createElement('div')
    el.className = 'current-location-marker'
    el.style.position = 'relative'

    // Add marker to map
    currentLocationMarker.current = new mapboxgl.Marker(el, {
      anchor: 'center',
    })
      .setLngLat(coords)
      .addTo(map.current)

    console.log('[v0] Glowing marker added at:', coords)
  }

  const handleExitDirections = () => {
    // Clear route state
    setDestCoords(null)
    setCurrentETA(null)
    setCurrentDistance(null)
    setIsRouteActive(false)

    // Stop ETA updates
    if (globalRouteEngine) {
      globalRouteEngine.stopETAUpdates()
      globalRouteEngine = null
    }

    // Remove route from map
    if (map.current) {
      // Remove route layer and source
      if (map.current.getLayer('route')) {
        map.current.removeLayer('route')
      }
      if (map.current.getSource('route')) {
        map.current.removeSource('route')
      }

      // Remove destination markers
      const markers = document.querySelectorAll('.mapboxgl-marker')
      markers.forEach((marker) => {
        // Keep only the current location marker
        if (!marker.querySelector('.current-location-marker')) {
          marker.remove()
        }
      })
    }

    console.log('[v0] Directions exited')
    trackEvent('route_ended', {
      eta_minutes: currentETA ? Math.round(currentETA) : null,
      distance_km: currentDistance ? Number((currentDistance / 1000).toFixed(1)) : null,
    })
  }

  return (
    <div className="relative w-full h-full">
      <div ref={mapContainer} className="w-full h-full" />

      {/* Google Maps style header with search */}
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

      {/* Current location button - Google Maps style floating button */}
      {!isLoadingLocation && sourceCoords && (
        <button
          onClick={handleRecenterLocation}
          disabled={isRecenteringLocation}
          className="absolute bottom-24 right-4 z-30 flex items-center justify-center w-12 h-12 bg-white border border-gray-200 rounded-lg shadow-lg hover:shadow-xl transition-all disabled:opacity-50"
          aria-label="Current location"
          title="Go to current location"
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

      {/* Location error state */}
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

      {/* ETA Display - Shows when route is active */}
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

      {/* Exit Directions Button - Shows when route is active */}
      {isRouteActive && (
        <button
          onClick={handleExitDirections}
          className="absolute top-20 right-4 z-30 px-3 py-2 bg-red-500 hover:bg-red-600 text-white rounded-lg shadow-lg transition-all font-medium text-sm flex items-center gap-2 active:scale-95"
          aria-label="Exit directions"
          title="Exit navigation"
        >
          <svg
            className="w-4 h-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
          Exit
        </button>
      )}
    </div>
  )
}

'use client'

import { useEffect, useRef, useCallback, useState } from 'react'
import { Loader, MapPin } from 'lucide-react'
import { getUserLocation, coordsToMapbox } from '@/lib/location-google'
import { RouteEngine } from '@/services/routeEngine-google'
import DestinationSelector from './DestinationSelector'
import PlaceDetailsPanel from './PlaceDetailsPanel'
import SearchResultsList from './SearchResultsList'
import TransportModeSelector from './TransportModeSelector'
import TurnByTurnPanel from '@/components/TurnByTurnPanel'
import { trackEvent } from '@/lib/analytics'
import { startProactiveMonitoring, stopProactiveMonitoring, ProactiveSuggestion } from '@/lib/proactiveMonitor'
import { speak } from '@/lib/speech'
import { getAIBrain } from '@/lib/aiBrain'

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

export function setDestinationDirect(dest: { name: string; coords: [number, number]; waypoints?: Array<{ name: string; location: [number, number] }> }) {
  console.log('[MapView] setDestinationDirect called with:', dest)
  // Directly set the destination on the MapView component instance
  // We need to find a way to update destCoords state
  // Since we can't access state from here, we'll dispatch a custom event
  const event = new CustomEvent('setDestinationDirect', { detail: dest })
  window.dispatchEvent(event)
}

export function cancelNavigation() {
  console.log('[MapView] cancelNavigation called')
  // Dispatch custom event to trigger exit
  const event = new CustomEvent('cancelNavigation')
  window.dispatchEvent(event)
}

export function startNavigationWithMode(mode?: 'DRIVING' | 'TWO_WHEELER' | 'WALKING') {
  console.log('[MapView] startNavigationWithMode called with mode:', mode)
  // Dispatch custom event to trigger navigation start from transport selector
  const event = new CustomEvent('startNavigationWithMode', { detail: { mode } })
  window.dispatchEvent(event)
}

export default function MapView() {
  const mapContainer = useRef<HTMLDivElement>(null)
  const map = useRef<google.maps.Map | null>(null)
  const currentLocationMarker = useRef<google.maps.Marker | null>(null)
  const selectedPlaceMarker = useRef<google.maps.Marker | null>(null)
  const poiMarkers = useRef<google.maps.Marker[]>([]) // POI markers from Places API
  const tollMarkers = useRef<google.maps.Marker[]>([])
  const cameraMarkers = useRef<google.maps.Marker[]>([])
  const trafficLayer = useRef<google.maps.TrafficLayer | null>(null)
  const airQualityOverlay = useRef<google.maps.Polygon | null>(null)
  const routePolyline = useRef<google.maps.Polyline | null>(null)
  const previewPolyline = useRef<google.maps.Polyline | null>(null) // For previewing routes in transport selector
  const pendingWaypoints = useRef<Array<{ name: string; location: [number, number] }> | null>(null)
  const searchResultMarkers = useRef<google.maps.Marker[]>([]) // Markers for search results
  const watchIdRef = useRef<number | null>(null) // For tracking real-time location during navigation
  const lastPositionRef = useRef<[number, number] | null>(null) // Store last position to filter noise
  const [sourceCoords, setSourceCoords] = useState<[number, number] | null>(null)
  const [destCoords, setDestCoords] = useState<[number, number] | null>(null)
  const [destName, setDestName] = useState<string | null>(null) // Store destination name
  const [originName, setOriginName] = useState<string>('Your location') // Store origin name
  const [isLoadingLocation, setIsLoadingLocation] = useState(true)
  const [locationError, setLocationError] = useState<string | null>(null)
  const [isRecenteringLocation, setIsRecenteringLocation] = useState(false)
  const [currentETA, setCurrentETA] = useState<number | null>(null)
  const [currentDistance, setCurrentDistance] = useState<number | null>(null)
  const [steps, setSteps] = useState<any[]>([])
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(0)
  const [isRouteActive, setIsRouteActive] = useState(false)
  const [isMapLoaded, setIsMapLoaded] = useState(false)
  const [showTrafficLayer, setShowTrafficLayer] = useState(true)
  const [showLegend, setShowLegend] = useState(false)
  const [enrichedData, setEnrichedData] = useState<any>(null)
  const [weatherInfo, setWeatherInfo] = useState<string>('')
  const [airQualityInfo, setAirQualityInfo] = useState<{ aqi: number; level: string } | null>(null)
  const [selectedPlace, setSelectedPlace] = useState<any>(null)
  const [searchResults, setSearchResults] = useState<any[]>([]) // Multiple search results
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null)
  const [showTransportModeSelector, setShowTransportModeSelector] = useState(false)
  const [pendingNavigation, setPendingNavigation] = useState<{ name: string; coords: [number, number] } | null>(null)
  const [selectedTravelMode, setSelectedTravelMode] = useState<'DRIVING' | 'TWO_WHEELER' | 'WALKING'>('DRIVING')
  const [isNavigationView, setIsNavigationView] = useState(true) // true = close 3D view, false = overview
  const [mapType, setMapType] = useState<'roadmap' | 'satellite'>('roadmap')
  const [isChatPanelExpanded, setIsChatPanelExpanded] = useState(false)
  const [isMapControlsMenuOpen, setIsMapControlsMenuOpen] = useState(false)

  // Listen for chat panel state changes
  useEffect(() => {
    const handleChatPanelStateChange = (event: Event) => {
      const customEvent = event as CustomEvent
      setIsChatPanelExpanded(customEvent.detail.isExpanded)
    }
    window.addEventListener('chatPanelStateChange', handleChatPanelStateChange)
    return () => window.removeEventListener('chatPanelStateChange', handleChatPanelStateChange)
  }, [])

  // Listen for direct destination setting from ChatPanel
  useEffect(() => {
    const handleSetDestinationDirect = (event: Event) => {
      const customEvent = event as CustomEvent
      const dest = customEvent.detail as { name: string; coords: [number, number]; waypoints?: Array<{ name: string; location: [number, number] }> }
      console.log('[MapView] Received setDestinationDirect event:', dest)
      
      // Store waypoints for later - RouteEngine may not exist yet
      if (dest.waypoints && dest.waypoints.length > 0) {
        console.log('[MapView] Storing waypoints to add after RouteEngine init:', dest.waypoints.map(w => w.name))
        pendingWaypoints.current = dest.waypoints
      } else {
        pendingWaypoints.current = null
      }
      
      setDestCoords(dest.coords)
      setDestName(dest.name) // Store destination name
    }

    const handleCancelNavigation = () => {
      console.log('[MapView] Received cancelNavigation event')
      handleExitDirections()
    }
    
    const handleStartNavigationEvent = (e: any) => {
      console.log('[MapView] Received startNavigationWithMode event')
      const brain = getAIBrain()
      if (brain) {
        const pending = brain.getPendingNavigation()
        if (pending) {
          console.log('[MapView] Starting navigation from AI:', pending)
          const mode = e.detail?.mode || pending.mode
          
          // Set state and start navigation directly
          setSelectedTravelMode(mode)
          setShowTransportModeSelector(false)
          
          // Clear preview polyline
          if (previewPolyline.current) {
            previewPolyline.current.setMap(null)
            previewPolyline.current = null
          }
          
          // Start navigation
          setDestCoords(pending.destination.coords)
          setDestName(pending.destination.name)
          setSelectedPlace(null)
          
          // Remove selected place marker
          if (selectedPlaceMarker.current) {
            selectedPlaceMarker.current.setMap(null)
            selectedPlaceMarker.current = null
          }
          
          // Clear search results
          clearSearchResults()
          
          // Start real-time location tracking
          startLocationTracking()
          
          console.log('[MapView] Navigation started to:', pending.destination.name, pending.destination.coords, 'via', mode)
          if (onDestinationSetCallback) {
            onDestinationSetCallback(pending.destination)
          }
          
          // Clear pending from AI Brain
          brain.setPendingNavigation(null)
          brain.setRouteOptions([])
          setPendingNavigation(null)
        } else {
          console.warn('[MapView] No pending navigation in AI Brain')
        }
      }
    }

    window.addEventListener('setDestinationDirect', handleSetDestinationDirect)
    window.addEventListener('cancelNavigation', handleCancelNavigation)
    window.addEventListener('startNavigationWithMode', handleStartNavigationEvent)
    return () => {
      window.removeEventListener('setDestinationDirect', handleSetDestinationDirect)
      window.removeEventListener('cancelNavigation', handleCancelNavigation)
      window.removeEventListener('startNavigationWithMode', handleStartNavigationEvent)
    }
  }, [])

  // Listen for AQI data updates (without displaying intrusive overlay)
  useEffect(() => {
    const checkAQI = setInterval(() => {
      const aqiData = (window as any).__aqiData
      if (aqiData && (!airQualityInfo || aqiData.aqi !== airQualityInfo.aqi)) {
        setAirQualityInfo(aqiData)
      }
    }, 1000)
    
    return () => clearInterval(checkAQI)
  }, [airQualityInfo])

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
          zoomControl: false,
          mapId: 'DEMO_MAP_ID',
          styles: [
            {
              featureType: 'poi',
              elementType: 'labels',
              stylers: [{ visibility: 'off' }],
            },
          ],
        })

        console.log('[MapView] Google Maps initialized')
        setIsMapLoaded(true)

        // Add traffic layer
        trafficLayer.current = new google.maps.TrafficLayer()
        if (showTrafficLayer) {
          trafficLayer.current.setMap(map.current)
        }

        // Control traffic layer visibility based on zoom level
        map.current.addListener('zoom_changed', () => {
          const zoom = map.current?.getZoom()
          if (trafficLayer.current && showTrafficLayer) {
            // Show traffic only at zoom level 11 or higher (more zoomed in)
            if (zoom && zoom >= 11) {
              trafficLayer.current.setMap(map.current)
            } else {
              trafficLayer.current.setMap(null)
            }
          }
        })

        // Add glowing current location marker
        addGlowingMarker(sourceCoords)
        
        // Get origin address name via reverse geocoding after map is loaded
        try {
          const geocoder = new google.maps.Geocoder()
          const result = await geocoder.geocode({
            location: { lat: sourceCoords[1], lng: sourceCoords[0] }
          })
          if (result.results && result.results.length > 0) {
            // Get first result which is usually the most specific address
            const address = result.results[0].formatted_address
            setOriginName(address)
            console.log('[MapView] Origin address:', address)
          }
        } catch (geoError) {
          console.error('[MapView] Geocoding error:', geoError)
          // Keep default "Your location" if geocoding fails
        }
        
        // Notify AI Brain of current location
        const brain = getAIBrain()
        if (brain) {
          brain.updateLocation(sourceCoords)
        }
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
        console.log('[MapView] Drawing route from', sourceCoords, 'to', destCoords)
        
        // Clean up existing RouteEngine before creating a new one
        if (globalRouteEngine) {
          console.log('[MapView] Cleaning up existing RouteEngine')
          globalRouteEngine.clearRoute()
          globalRouteEngine = null
        }
        
        setIsRouteActive(true)
        trackEvent('route_started', {
          source: { lng: sourceCoords[0], lat: sourceCoords[1] },
          destination: { lng: destCoords[0], lat: destCoords[1] },
        })

        // Initialize RouteEngine with ETA callback
        const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || ''
        
        // Prepare initial waypoints if any are pending
        const initialWaypoints = pendingWaypoints.current 
          ? pendingWaypoints.current.map(wp => wp.location)
          : undefined
        
        if (initialWaypoints && initialWaypoints.length > 0) {
          console.log('[MapView] Initializing RouteEngine with', initialWaypoints.length, 'waypoints:', pendingWaypoints.current?.map(w => w.name))
        }
        
        console.log('[MapView] Creating RouteEngine instance with destination:', destName, 'mode:', selectedTravelMode)
        // Two-wheeler uses DRIVING mode (follows same roads as cars)
        const travelMode = selectedTravelMode === 'TWO_WHEELER'
          ? google.maps.TravelMode.DRIVING
          : selectedTravelMode === 'DRIVING' 
          ? google.maps.TravelMode.DRIVING
          : google.maps.TravelMode.WALKING
        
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
          },
          initialWaypoints,
          destName || undefined, // Pass destination name
          travelMode // Pass travel mode
        )
        console.log('[MapView] RouteEngine initialized')
        
        // Notify AI Brain of navigation start
        const brain = getAIBrain()
        if (brain && destCoords) {
          brain.setRouteEngine(globalRouteEngine)
          // Record destination visit (name would come from somewhere else, placeholder for now)
          // brain.recordLocationVisit(destName, destCoords)
        }
        
        // Clear pending waypoints after initialization
        if (pendingWaypoints.current) {
          pendingWaypoints.current = null
        }
        
        setIsRouteActive(true)
        // Note: trackEvent with destination name was removed since dest is not in scope
        trackEvent('route_started')
        
        // Proactive monitoring disabled - requires Google Weather/AirQuality/Pollen APIs
        // to be properly configured in Google Cloud Console
        // startProactiveMonitoring(
        //   globalRouteEngine,
        //   (suggestion: ProactiveSuggestion) => {
        //     console.log('[MapView] Proactive suggestion:', suggestion)
        //     
        //     // Speak the suggestion
        //     speak(suggestion.message)
        //     
        //     // Show visual notification (could be a toast)
        //     console.log(`[AI Copilot - ${suggestion.priority}]: ${suggestion.message}`)
        //     
        //     trackEvent('proactive_suggestion', {
        //       type: suggestion.type,
        //       priority: suggestion.priority,
        //       message: suggestion.message,
        //     })
        //   },
        //   120000 // Check every 2 minutes
        // )
        
        console.log('[MapView] Proactive AI monitoring started')
        
        // Start real-time location tracking for navigation
        startLocationTracking()
        console.log('[MapView] Real-time location tracking started for navigation')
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
      // Stop location tracking when route changes or component unmounts
      stopLocationTracking()
    }
  }, [sourceCoords, destCoords, destName, selectedTravelMode, isMapLoaded])

  const handleDestinationSelect = (dest: any) => {
    // Clear any existing search results
    clearSearchResults()
    
    // Record destination selection to AI Brain
    const brain = getAIBrain()
    if (brain) {
      brain.recordCommand(`destination selected: ${dest.name}`)
    }
    
    // Show place details panel instead of directly navigating
    setSelectedPlace(dest)
    console.log('[MapView] Place selected for details:', dest.name)
    
    // Center map on selected place
    if (map.current) {
      map.current.panTo({ lat: dest.coords[1], lng: dest.coords[0] })
      map.current.setZoom(15)
      
      // Add marker for selected place
      if (selectedPlaceMarker.current) {
        selectedPlaceMarker.current.setMap(null)
      }
      
      selectedPlaceMarker.current = new google.maps.Marker({
        position: { lat: dest.coords[1], lng: dest.coords[0] },
        map: map.current,
        title: dest.name,
        animation: google.maps.Animation.DROP,
        icon: {
          url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(`
            <svg width="32" height="40" viewBox="0 0 32 40" xmlns="http://www.w3.org/2000/svg">
              <path d="M16 0C7.2 0 0 7.2 0 16c0 11 16 24 16 24s16-13 16-24C32 7.2 24.8 0 16 0z" fill="#EA4335"/>
              <circle cx="16" cy="16" r="6" fill="white"/>
            </svg>
          `),
          scaledSize: new google.maps.Size(32, 40),
          anchor: new google.maps.Point(16, 40),
        },
      })
    }
  }
  
  const handleStartNavigation = (dest: { name: string; coords: [number, number] }) => {
    // Show transport mode selector instead of directly starting navigation
    setPendingNavigation(dest)
    setShowTransportModeSelector(true)
    
    // Close search results and place details panels
    setSearchResults([])
    setSelectedPlace(null)
    setSelectedResultId(null)
    
    // Inform AI Brain about pending navigation
    const brain = getAIBrain()
    if (brain) {
      brain.setPendingNavigation(dest)
    }
  }

  const handleModeChange = async (mode: 'DRIVING' | 'TWO_WHEELER' | 'WALKING') => {
    // Update selected mode for preview and show route on map
    console.log('[MapView] Preview mode changed to:', mode)
    setSelectedTravelMode(mode)
    
    // Record mode selection to AI Brain
    const brain = getAIBrain()
    if (brain) {
      brain.recordCommand(`transport mode preview: ${mode}`)
      if (pendingNavigation) {
        brain.setPendingNavigation(pendingNavigation, mode)
      }
    }
    
    if (!pendingNavigation || !sourceCoords || !map.current) return

    try {
      const directionsService = new google.maps.DirectionsService()
      const travelMode = mode === 'TWO_WHEELER' 
        ? google.maps.TravelMode.DRIVING 
        : google.maps.TravelMode[mode as 'DRIVING' | 'WALKING']
      
      const result = await directionsService.route({
        origin: { lat: sourceCoords[1], lng: sourceCoords[0] },
        destination: { lat: pendingNavigation.coords[1], lng: pendingNavigation.coords[0] },
        travelMode: travelMode,
      })

      if (result.routes && result.routes.length > 0) {
        const route = result.routes[0]
        
        // Clear existing preview polyline
        if (previewPolyline.current) {
          previewPolyline.current.setMap(null)
        }

        // Draw preview route
        previewPolyline.current = new google.maps.Polyline({
          path: route.overview_path,
          geodesic: true,
          strokeColor: '#1E88E5',
          strokeOpacity: 0.8,
          strokeWeight: 5,
          map: map.current,
        })

        // Fit map to show the route
        const bounds = new google.maps.LatLngBounds()
        route.overview_path.forEach(point => bounds.extend(point))
        map.current.fitBounds(bounds, { padding: 100 })

        console.log('[MapView] Preview route drawn for', mode)
      }
    } catch (error) {
      console.error('[MapView] Error fetching preview route:', error)
    }
  }

  const handleTransportModeSelect = (mode: 'DRIVING' | 'TWO_WHEELER' | 'WALKING') => {
    if (!pendingNavigation) return
    
    console.log('[MapView] Starting navigation with mode:', mode)
    setSelectedTravelMode(mode)
    setShowTransportModeSelector(false)
    
    // Record navigation start to AI Brain
    const brain = getAIBrain()
    if (brain) {
      brain.recordCommand(`navigation started: ${pendingNavigation.name} via ${mode}`)
      brain.recordLocationVisit(pendingNavigation.name, pendingNavigation.coords)
    }
    
    // Clear preview polyline
    if (previewPolyline.current) {
      previewPolyline.current.setMap(null)
      previewPolyline.current = null
    }
    
    // Now actually start navigation with the selected mode
    setDestCoords(pendingNavigation.coords)
    setDestName(pendingNavigation.name)
    setSelectedPlace(null)
    
    // Remove selected place marker
    if (selectedPlaceMarker.current) {
      selectedPlaceMarker.current.setMap(null)
      selectedPlaceMarker.current = null
    }
    
    // Clear search results
    clearSearchResults()
    
    // Start real-time location tracking
    startLocationTracking()
    
    console.log('[MapView] Navigation started to:', pendingNavigation.name, pendingNavigation.coords, 'via', mode)
    if (onDestinationSetCallback) {
      onDestinationSetCallback(pendingNavigation)
    }
    
    setPendingNavigation(null)
  }
  
  const startLocationTracking = () => {
    console.log('[MapView] Starting real-time location tracking')
    
    if (!navigator.geolocation) {
      console.error('[MapView] Geolocation not supported')
      return
    }
    
    // Stop any existing watch
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current)
    }
    
    let lastRecenterTime = 0
    let lastUpdateTime = 0
    
    // Start watching position
    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const { latitude, longitude, heading, accuracy } = position.coords
        const newCoords: [number, number] = [longitude, latitude]
        
        // Filter out low accuracy positions (GPS noise)
        if (accuracy > 50) {
          console.log('[MapView] Ignoring low accuracy position:', accuracy, 'm')
          return
        }
        
        // Check if position actually changed significantly (more than 5 meters)
        if (lastPositionRef.current) {
          const distance = calculateDistance(lastPositionRef.current, newCoords)
          if (distance < 5) {
            // Position hasn't changed significantly, skip update to reduce jitter
            return
          }
        }
        
        const now = Date.now()
        // Throttle updates to every 2 seconds minimum
        if (now - lastUpdateTime < 2000) {
          return
        }
        
        console.log('[MapView] Location update:', latitude, longitude, 'heading:', heading, 'accuracy:', accuracy)
        
        // Store this position
        lastPositionRef.current = newCoords
        lastUpdateTime = now
        
        // Update source coordinates
        setSourceCoords(newCoords)
        
        // Smoothly update marker position instead of recreating
        if (map.current) {
          if (currentLocationMarker.current) {
            // Update existing marker smoothly
            updateMarkerPosition(newCoords, heading || undefined)
          } else {
            // Create marker if it doesn't exist
            addGlowingMarker(newCoords, heading || undefined)
          }
          
          // Update camera for navigation view
          if (isNavigationView) {
            // Close 3D navigation view - always follow user smoothly
            if (now - lastRecenterTime > 2000) { // Update every 2 seconds
              map.current.panTo({ lat: latitude, lng: longitude })
              
              // Set tilt and heading for 3D perspective
              map.current.setTilt(45) // Tilt camera for 3D view
              if (heading !== null && heading !== undefined) {
                map.current.setHeading(heading) // Rotate map to user's heading
              }
              map.current.setZoom(18) // Close zoom for navigation
              
              lastRecenterTime = now
            }
          } else {
            // Overview mode - show full route, recenter less frequently
            if (now - lastRecenterTime > 5000) { // Only recenter every 5 seconds
              const mapCenter = map.current.getCenter()
              if (mapCenter) {
                const centerLat = mapCenter.lat()
                const centerLng = mapCenter.lng()
                const distance = calculateDistance([centerLng, centerLat], newCoords)
                
                // If user moved more than 1km from center, recenter
                if (distance > 1000) {
                  map.current.panTo({ lat: latitude, lng: longitude })
                  map.current.setTilt(0) // Top-down view for overview
                  map.current.setHeading(0) // North up
                  lastRecenterTime = now
                }
              }
            }
          }
        }
        
        // Update ETA and distance
        if (destCoords) {
          updateNavigationProgress(newCoords)
        }
      },
      (error) => {
        console.error('[MapView] Location tracking error:', error)
      },
      {
        enableHighAccuracy: true,
        maximumAge: 2000, // Allow 2 second old positions to reduce jitter
        timeout: 10000 // Increase timeout
      }
    )
  }
  
  const stopLocationTracking = () => {
    console.log('[MapView] Stopping real-time location tracking')
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current)
      watchIdRef.current = null
    }
  }
  
  const toggleNavigationView = () => {
    setIsNavigationView(!isNavigationView)
    
    if (map.current && sourceCoords) {
      if (!isNavigationView) {
        // Switching to navigation view - close 3D
        map.current.setTilt(45)
        map.current.setZoom(18)
        map.current.panTo({ lat: sourceCoords[1], lng: sourceCoords[0] })
      } else {
        // Switching to overview - show full route
        map.current.setTilt(0)
        map.current.setHeading(0)
        
        if (destCoords) {
          // Fit bounds to show full route
          const bounds = new google.maps.LatLngBounds()
          bounds.extend({ lat: sourceCoords[1], lng: sourceCoords[0] })
          bounds.extend({ lat: destCoords[1], lng: destCoords[0] })
          map.current.fitBounds(bounds, { padding: 100 })
        }
      }
    }
  }
  
  const updateNavigationProgress = async (currentPos: [number, number]) => {
    if (!destCoords || !globalRouteEngine) return
    
    try {
      // Calculate remaining distance
      const remainingDistance = calculateDistance(currentPos, destCoords)
      setCurrentDistance(remainingDistance)
      
      // Check if close to next step and advance
      if (steps.length > 0 && currentStepIndex < steps.length) {
        const currentStep = steps[currentStepIndex]
        if (currentStep?.end_location) {
          const stepCoords: [number, number] = [
            currentStep.end_location.lng(),
            currentStep.end_location.lat()
          ]
          const distanceToStep = calculateDistance(currentPos, stepCoords)
          
          // If within 30m of step completion, advance to next step
          if (distanceToStep < 30 && currentStepIndex < steps.length - 1) {
            console.log('[MapView] Advancing to next step:', currentStepIndex + 1)
            setCurrentStepIndex(currentStepIndex + 1)
            
            // Speak next instruction
            const nextStep = steps[currentStepIndex + 1]
            if (nextStep?.instructions) {
              speak(nextStep.instructions.replace(/<[^>]*>/g, ''))
            }
          }
        }
      }
      
      // Check if reached destination (within 20m)
      if (remainingDistance < 20) {
        console.log('[MapView] Destination reached!')
        speak('You have arrived at your destination')
        handleCancelNavigation()
      }
    } catch (error) {
      console.error('[MapView] Error updating navigation progress:', error)
    }
  }

  const handleNearbySearch = (query: string, results: any[]) => {
    console.log('[MapView] Nearby search results:', results.length, 'places for', query)
    console.log('[MapView] Results:', results)
    
    // Record search activity to AI Brain
    const brain = getAIBrain()
    if (brain) {
      brain.recordCommand(`search: ${query} (${results.length} results)`)
    }
    
    // Calculate distances from user location
    if (sourceCoords) {
      results = results.map(result => ({
        ...result,
        distance: calculateDistance(sourceCoords, result.coords)
      }))
      // Sort by distance
      results.sort((a, b) => (a.distance || 0) - (b.distance || 0))
    }
    
    console.log('[MapView] Setting search results state with', results.length, 'items')
    setSearchResults(results)
    setSelectedResultId(null)
    
    // Feed search results to AI Brain
    if (brain) {
      brain.setSearchResults(query, results)
    }
    
    // Display markers for all results
    displaySearchResultMarkers(results)
    
    // Fit map to show all results
    if (map.current && results.length > 0) {
      const bounds = new google.maps.LatLngBounds()
      results.forEach(result => {
        bounds.extend({ lat: result.coords[1], lng: result.coords[0] })
      })
      if (sourceCoords) {
        bounds.extend({ lat: sourceCoords[1], lng: sourceCoords[0] })
      }
      map.current.fitBounds(bounds, 50)
    }
  }

  const calculateDistance = (from: [number, number], to: [number, number]) => {
    // Haversine formula
    const R = 6371e3 // Earth radius in meters
    const φ1 = (from[1] * Math.PI) / 180
    const φ2 = (to[1] * Math.PI) / 180
    const Δφ = ((to[1] - from[1]) * Math.PI) / 180
    const Δλ = ((to[0] - from[0]) * Math.PI) / 180

    const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
      Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2)
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))

    return R * c // Distance in meters
  }

  const displaySearchResultMarkers = (results: any[]) => {
    // Clear existing markers only (not the search results state)
    searchResultMarkers.current.forEach(marker => marker.setMap(null))
    searchResultMarkers.current = []
    
    if (!map.current) return
    
    results.forEach((result, index) => {
      const marker = new google.maps.Marker({
        position: { lat: result.coords[1], lng: result.coords[0] },
        map: map.current!,
        title: result.name,
        label: {
          text: (index + 1).toString(),
          color: 'white',
          fontSize: '12px',
          fontWeight: 'bold',
        },
        icon: {
          url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(`
            <svg width="32" height="40" viewBox="0 0 32 40" xmlns="http://www.w3.org/2000/svg">
              <path d="M16 0C7.2 0 0 7.2 0 16c0 11 16 24 16 24s16-13 16-24C32 7.2 24.8 0 16 0z" fill="#EA4335"/>
              <circle cx="16" cy="16" r="8" fill="white"/>
            </svg>
          `),
          scaledSize: new google.maps.Size(32, 40),
          anchor: new google.maps.Point(16, 40),
        },
      })
      
      marker.addListener('click', () => {
        handleSearchResultClick(result)
      })
      
      searchResultMarkers.current.push(marker)
    })
  }

  const clearSearchResults = () => {
    // Remove all search result markers
    searchResultMarkers.current.forEach(marker => marker.setMap(null))
    searchResultMarkers.current = []
    setSearchResults([])
    setSelectedResultId(null)
    
    // Clear from AI Brain
    const brain = getAIBrain()
    if (brain) {
      brain.clearSearchResults()
    }
  }

  const handleSearchResultClick = (result: any) => {
    console.log('[MapView] Search result clicked:', result.name)
    setSelectedResultId(result.placeId)
    setSelectedPlace(result)
    
    // Record place view to AI Brain
    const brain = getAIBrain()
    if (brain) {
      brain.recordCommand(`viewed place: ${result.name}`)
    }
    
    // Center map on selected result
    if (map.current) {
      map.current.panTo({ lat: result.coords[1], lng: result.coords[0] })
      map.current.setZoom(16)
    }
  }

  const handleSearchResultNavigate = (result: any) => {
    // Record navigation intent to AI Brain
    const brain = getAIBrain()
    if (brain) {
      brain.recordCommand(`navigation requested: ${result.name} from search results`)
    }
    handleStartNavigation({ name: result.name, coords: result.coords })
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

  const addGlowingMarker = (coords: [number, number], heading?: number) => {
    if (!map.current) return

    if (currentLocationMarker.current) {
      currentLocationMarker.current.setMap(null)
    }

    // If navigation is active and we have heading, show arrow pointing in direction
    const isNavigating = isRouteActive || destCoords !== null
    
    if (isNavigating && heading !== undefined) {
      // Navigation arrow marker
      currentLocationMarker.current = new google.maps.Marker({
        position: { lat: coords[1], lng: coords[0] },
        map: map.current,
        icon: {
          path: 'M 0,-20 L 10,10 L 0,5 L -10,10 Z', // Arrow shape
          fillColor: '#4285F4',
          fillOpacity: 1,
          strokeColor: '#ffffff',
          strokeWeight: 2,
          scale: 1.2,
          rotation: heading, // Rotate arrow to heading direction
        },
        zIndex: 1000,
      })
    } else {
      // Regular dot marker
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
    }

    console.log('[MapView] Location marker added', isNavigating ? 'with navigation arrow' : 'as dot')
  }
  
  const updateMarkerPosition = (coords: [number, number], heading?: number) => {
    if (!map.current || !currentLocationMarker.current) return
    
    const newPosition = { lat: coords[1], lng: coords[0] }
    
    // Smoothly update position
    currentLocationMarker.current.setPosition(newPosition)
    
    // Update icon if heading changed (for navigation arrow)
    const isNavigating = isRouteActive || destCoords !== null
    if (isNavigating && heading !== undefined) {
      const currentIcon = currentLocationMarker.current.getIcon() as google.maps.Symbol
      if (currentIcon && typeof currentIcon === 'object') {
        // Only update if heading changed significantly (more than 10 degrees)
        const rotationDiff = Math.abs((currentIcon.rotation || 0) - heading)
        if (rotationDiff > 10) {
          currentLocationMarker.current.setIcon({
            ...currentIcon,
            rotation: heading,
          })
        }
      }
    }
  }
  
  // Display toll plaza markers
  const displayTollMarkers = (tolls: Array<{ name: string; location: [number, number]; cost: number }>) => {
    if (!map.current) return
    
    // Clear existing toll markers
    tollMarkers.current.forEach(marker => marker.setMap(null))
    tollMarkers.current = []
    
    tolls.forEach(toll => {
      const marker = new google.maps.Marker({
        position: { lat: toll.location[1], lng: toll.location[0] },
        map: map.current!,
        title: toll.name,
        icon: {
          url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(`
            <svg width="32" height="32" viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">
              <circle cx="16" cy="16" r="14" fill="#FFD700" stroke="#B8860B" stroke-width="2"/>
              <text x="16" y="21" font-family="Arial" font-size="16" font-weight="bold" text-anchor="middle" fill="#000">₹</text>
            </svg>
          `),
          scaledSize: new google.maps.Size(32, 32),
        },
        zIndex: 200,
      })
      
      const infoWindow = new google.maps.InfoWindow({
        content: `
          <div style="padding: 8px;">
            <h3 style="margin: 0 0 4px 0; font-size: 14px; font-weight: 600;">${toll.name}</h3>
            <p style="margin: 0; font-size: 13px; color: #000; font-weight: 500;">₹${toll.cost}</p>
          </div>
        `,
      })
      
      marker.addListener('click', () => {
        infoWindow.open(map.current!, marker)
      })
      
      tollMarkers.current.push(marker)
    })
    
    console.log(`[MapView] Displayed ${tolls.length} toll markers`)
  }
  
  // Display speed camera markers
  const displayCameraMarkers = (cameras: Array<{ location: [number, number]; speedLimit: number }>) => {
    if (!map.current) return
    
    // Clear existing camera markers
    cameraMarkers.current.forEach(marker => marker.setMap(null))
    cameraMarkers.current = []
    
    cameras.forEach(camera => {
      const marker = new google.maps.Marker({
        position: { lat: camera.location[1], lng: camera.location[0] },
        map: map.current!,
        title: `Speed Camera (${camera.speedLimit} km/h)`,
        icon: {
          url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(`
            <svg width="28" height="28" viewBox="0 0 28 28" xmlns="http://www.w3.org/2000/svg">
              <circle cx="14" cy="14" r="12" fill="#FF0000" stroke="#ffffff" stroke-width="2"/>
              <rect x="9" y="9" width="10" height="7" rx="1" fill="#ffffff"/>
              <circle cx="14" cy="12" r="2" fill="#FF0000"/>
            </svg>
          `),
          scaledSize: new google.maps.Size(28, 28),
        },
        zIndex: 150,
      })
      
      const infoWindow = new google.maps.InfoWindow({
        content: `
          <div style="padding: 8px;">
            <h3 style="margin: 0 0 4px 0; font-size: 14px; font-weight: 600;">⚠️ Speed Camera</h3>
            <p style="margin: 0; font-size: 12px; color: #666;">Speed Limit: ${camera.speedLimit} km/h</p>
          </div>
        `,
      })
      
      marker.addListener('click', () => {
        infoWindow.open(map.current!, marker)
      })
      
      cameraMarkers.current.push(marker)
    })
    
    console.log(`[MapView] Displayed ${cameras.length} camera markers`)
  }
  
  // Function to display POI markers from enriched route data
  const displayPOIMarkers = (pois: Array<{ name: string; location: [number, number]; type: string; rating: number; openNow: boolean }>) => {
    if (!map.current) return
    
    // Clear existing POI markers
    poiMarkers.current.forEach(marker => marker.setMap(null))
    poiMarkers.current = []
    
    console.log(`[MapView] Displaying ${pois.length} POI markers`)
    
    // POI icon configuration
    const getPoiIcon = (type: string) => {
      const icons: Record<string, { color: string; emoji: string }> = {
        restaurant: { color: '#FF4444', emoji: '🍴' },
        gas_station: { color: '#FFA500', emoji: '⛽' },
        hotel: { color: '#4285F4', emoji: '🏨' },
        cafe: { color: '#8B4513', emoji: '☕' },
        parking: { color: '#666666', emoji: '🅿️' },
        hospital: { color: '#FF0000', emoji: '🏥' },
        pharmacy: { color: '#00FF00', emoji: '💊' },
        atm: { color: '#FFD700', emoji: '💰' },
      }
      
      const config = icons[type] || { color: '#888888', emoji: '📍' }
      
      return {
        url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(`
          <svg width="36" height="36" viewBox="0 0 36 36" xmlns="http://www.w3.org/2000/svg">
            <circle cx="18" cy="18" r="14" fill="${config.color}" stroke="#ffffff" stroke-width="3" opacity="0.9"/>
            <text x="18" y="23" font-size="16" text-anchor="middle">${config.emoji}</text>
          </svg>
        `),
        scaledSize: new google.maps.Size(36, 36),
      }
    }
    
    // Add new POI markers
    pois.forEach(poi => {
      const marker = new google.maps.Marker({
        position: { lat: poi.location[1], lng: poi.location[0] },
        map: map.current!,
        title: `${poi.name} (${poi.rating.toFixed(1)}⭐)`,
        icon: getPoiIcon(poi.type),
        zIndex: 100,
        animation: google.maps.Animation.DROP,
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
  
  // Display air quality overlay
  const displayAirQualityOverlay = (aqi: number, bounds: google.maps.LatLngBounds) => {
    if (!map.current) return
    
    // Clear existing overlay
    if (airQualityOverlay.current) {
      airQualityOverlay.current.setMap(null)
    }
    
    // Color based on AQI
    const getAQIColor = (aqi: number) => {
      if (aqi <= 50) return '#00E400' // Good
      if (aqi <= 100) return '#FFFF00' // Moderate
      if (aqi <= 150) return '#FF7E00' // Unhealthy for Sensitive
      if (aqi <= 200) return '#FF0000' // Unhealthy
      if (aqi <= 300) return '#8F3F97' // Very Unhealthy
      return '#7E0023' // Hazardous
    }
    
    const getAQILevel = (aqi: number) => {
      if (aqi <= 50) return 'Good'
      if (aqi <= 100) return 'Moderate'
      if (aqi <= 150) return 'Unhealthy for Sensitive'
      if (aqi <= 200) return 'Unhealthy'
      if (aqi <= 300) return 'Very Unhealthy'
      return 'Hazardous'
    }
    
    const ne = bounds.getNorthEast()
    const sw = bounds.getSouthWest()
    
    airQualityOverlay.current = new google.maps.Polygon({
      paths: [
        { lat: ne.lat(), lng: ne.lng() },
        { lat: ne.lat(), lng: sw.lng() },
        { lat: sw.lat(), lng: sw.lng() },
        { lat: sw.lat(), lng: ne.lng() },
      ],
      strokeColor: getAQIColor(aqi),
      strokeOpacity: 0.6,
      strokeWeight: 2,
      fillColor: getAQIColor(aqi),
      fillOpacity: 0.15,
      map: map.current,
      zIndex: 1,
    })
    
    setAirQualityInfo({ aqi, level: getAQILevel(aqi) })
    console.log(`[MapView] Air quality overlay: AQI ${aqi} (${getAQILevel(aqi)})`)
  }
  
  // Expose functions globally for ChatPanel to call
  useEffect(() => {
    ;(window as any).displayPOIMarkers = displayPOIMarkers
    ;(window as any).displayTollMarkers = displayTollMarkers
    ;(window as any).displayCameraMarkers = displayCameraMarkers
    ;(window as any).displayAirQualityOverlay = displayAirQualityOverlay
    return () => {
      delete (window as any).displayPOIMarkers
      delete (window as any).displayTollMarkers
      delete (window as any).displayCameraMarkers
      delete (window as any).displayAirQualityOverlay
    }
  }, [])

  const handleExitDirections = () => {
    setDestCoords(null)
    setCurrentETA(null)
    setCurrentDistance(null)
    setIsRouteActive(false)
    
    // Stop real-time location tracking
    stopLocationTracking()

    if (globalRouteEngine) {
      globalRouteEngine.stopETAUpdates()
      globalRouteEngine.clearRoute()
      globalRouteEngine = null
    }

    console.log('[MapView] Directions exited - route cleared')
    trackEvent('route_ended', {
      eta_minutes: currentETA ? Math.round(currentETA) : null,
      distance_km: currentDistance ? Number((currentDistance / 1000).toFixed(1)) : null,
    })
  }

  return (
    <div className="relative w-full h-full">
      <div ref={mapContainer} className="w-full h-full" />

      {/* Place Details Panel */}
      {selectedPlace && (
        <PlaceDetailsPanel
          place={selectedPlace}
          onClose={() => {
            setSelectedPlace(null)
            // Don't remove marker or clear search results - just close the panel
            // The search results list will reappear automatically
            // Only remove the red pin marker if there are no search results
            if (searchResults.length === 0 && selectedPlaceMarker.current) {
              selectedPlaceMarker.current.setMap(null)
              selectedPlaceMarker.current = null
            }
          }}
          onNavigate={handleStartNavigation}
        />
      )}

      {/* Transport Mode Selector */}
      {showTransportModeSelector && pendingNavigation && sourceCoords && (
        <TransportModeSelector
          origin={sourceCoords}
          destination={pendingNavigation.coords}
          originName={originName}
          destinationName={pendingNavigation.name}
          onStartNavigation={handleTransportModeSelect}
          onModeChange={handleModeChange}
          userLocation={sourceCoords}
          onLocationUpdate={(type, location) => {
            if (type === 'origin') {
              setSourceCoords(location.coords)
              setOriginName(location.name)
            } else {
              setPendingNavigation(location)
            }
            // Trigger route recalculation with current selected mode
            handleModeChange(selectedTravelMode)
          }}
          onClose={() => {
            setShowTransportModeSelector(false)
            setPendingNavigation(null)
            // Clear preview polyline
            if (previewPolyline.current) {
              previewPolyline.current.setMap(null)
              previewPolyline.current = null
            }
            // Clear route options and pending navigation from AI Brain
            const brain = getAIBrain()
            if (brain) {
              brain.setRouteOptions([])
              brain.setPendingNavigation(null)
            }
          }}
        />
      )}

      {/* Search bar - Hide during navigation */}
      {!isLoadingLocation && !isRouteActive && (
        <div className="absolute top-6 left-1/2 -translate-x-1/2 z-50 w-full max-w-md px-4">
          <div className="bg-white rounded-full shadow-lg">
            <DestinationSelector
              onDestinationSelect={handleDestinationSelect}
              onNearbySearch={handleNearbySearch}
              isLoading={false}
              userLocation={sourceCoords || undefined}
            />
          </div>
        </div>
      )}

      {/* Search Results List - Hide when place details are shown */}
      {searchResults.length > 0 && !selectedPlace && (
        <>
          {console.log('[MapView] Rendering SearchResultsList with', searchResults.length, 'results')}
          <SearchResultsList
            results={searchResults}
            onResultClick={handleSearchResultClick}
            onNavigate={handleSearchResultNavigate}
            onClose={clearSearchResults}
            selectedPlaceId={selectedResultId}
          />
        </>
      )}

      {/* Map controls */}
      {!isLoadingLocation && sourceCoords && (
        <div className={`absolute right-5 z-30 flex flex-col gap-3 transition-all duration-300 ${
          isChatPanelExpanded ? 'bottom-[25rem]' : 'bottom-32'
        }`}>
          {/* Navigation view toggle - only show during active navigation */}
          {isRouteActive && (
            <button
              onClick={toggleNavigationView}
              className="flex items-center justify-center w-14 h-14 bg-white rounded-full shadow-xl hover:shadow-2xl active:scale-95 transition-all"
              aria-label="Toggle view mode"
              title={isNavigationView ? 'Switch to Overview' : 'Switch to Navigation'}
            >
              <svg className={`w-7 h-7 ${isNavigationView ? 'text-gray-700' : 'text-blue-500'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="10" strokeWidth={2} />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 6v6l4 2" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 2v2M12 20v2M2 12h2M20 12h2" />
              </svg>
            </button>
          )}
          
          {/* Collapsible menu during navigation */}
          {isRouteActive ? (
            <>
              {/* Menu toggle button */}
              <button
                onClick={() => setIsMapControlsMenuOpen(!isMapControlsMenuOpen)}
                className="flex items-center justify-center w-14 h-14 rounded-full shadow-xl hover:shadow-2xl active:scale-95 transition-all bg-white text-gray-700"
                aria-label="Map options"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z" />
                </svg>
              </button>
              
              {/* Menu items - show when open */}
              {isMapControlsMenuOpen && (
                <>
                  {/* Map type toggle */}
                  <button
                    onClick={() => {
                      const newType = mapType === 'roadmap' ? 'satellite' : 'roadmap'
                      setMapType(newType)
                      if (map.current) {
                        map.current.setMapTypeId(newType)
                      }
                    }}
                    className="flex items-center justify-center w-14 h-14 rounded-full shadow-xl hover:shadow-2xl active:scale-95 transition-all bg-white text-gray-700"
                    aria-label="Toggle map type"
                  >
                    {mapType === 'roadmap' ? (
                      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                        <rect x="3" y="3" width="7" height="7" strokeLinecap="round" strokeLinejoin="round" />
                        <rect x="14" y="3" width="7" height="7" strokeLinecap="round" strokeLinejoin="round" />
                        <rect x="14" y="14" width="7" height="7" strokeLinecap="round" strokeLinejoin="round" />
                        <rect x="3" y="14" width="7" height="7" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    ) : (
                      <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                        <rect x="4" y="4" width="16" height="16" rx="2" strokeLinecap="round" strokeLinejoin="round" />
                        <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor" />
                        <path strokeLinecap="round" strokeLinejoin="round" d="M20 17L16 13L12 17L8 13L4 17" />
                      </svg>
                    )}
                  </button>
                  
                  {/* Traffic layer toggle */}
                  <button
                    onClick={() => {
                      const newState = !showTrafficLayer
                      setShowTrafficLayer(newState)
                      if (trafficLayer.current) {
                        trafficLayer.current.setMap(newState ? map.current : null)
                      }
                    }}
                    className={`flex items-center justify-center w-14 h-14 rounded-full shadow-xl hover:shadow-2xl active:scale-95 transition-all ${
                      showTrafficLayer ? 'bg-blue-500 text-white' : 'bg-white text-gray-700'
                    }`}
                    aria-label="Toggle traffic"
                  >
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
                    </svg>
                  </button>
                  
                  {/* Legend toggle */}
                  <button
                    onClick={() => setShowLegend(!showLegend)}
                    className={`flex items-center justify-center w-14 h-14 rounded-full shadow-xl hover:shadow-2xl active:scale-95 transition-all ${
                      showLegend ? 'bg-purple-500 text-white' : 'bg-white text-gray-700'
                    }`}
                    aria-label="Toggle legend"
                  >
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
                    </svg>
                  </button>
                </>
              )}
            </>
          ) : (
            /* Show all buttons when not navigating */
            <>
              {/* Map type toggle */}
              <button
                onClick={() => {
                  const newType = mapType === 'roadmap' ? 'satellite' : 'roadmap'
                  setMapType(newType)
                  if (map.current) {
                    map.current.setMapTypeId(newType)
                  }
                }}
                className="flex items-center justify-center w-14 h-14 rounded-full shadow-xl hover:shadow-2xl active:scale-95 transition-all bg-white text-gray-700"
                aria-label="Toggle map type"
                title={mapType === 'roadmap' ? 'Switch to Satellite' : 'Switch to Map'}
              >
                {mapType === 'roadmap' ? (
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                    <rect x="3" y="3" width="7" height="7" strokeLinecap="round" strokeLinejoin="round" />
                    <rect x="14" y="3" width="7" height="7" strokeLinecap="round" strokeLinejoin="round" />
                    <rect x="14" y="14" width="7" height="7" strokeLinecap="round" strokeLinejoin="round" />
                    <rect x="3" y="14" width="7" height="7" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : (
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                    <rect x="4" y="4" width="16" height="16" rx="2" strokeLinecap="round" strokeLinejoin="round" />
                    <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M20 17L16 13L12 17L8 13L4 17" />
                  </svg>
                )}
              </button>
              
              {/* Traffic layer toggle */}
              <button
                onClick={() => {
                  const newState = !showTrafficLayer
                  setShowTrafficLayer(newState)
                  if (trafficLayer.current) {
                    trafficLayer.current.setMap(newState ? map.current : null)
                  }
                }}
                className={`flex items-center justify-center w-14 h-14 rounded-full shadow-xl hover:shadow-2xl active:scale-95 transition-all ${
                  showTrafficLayer ? 'bg-blue-500 text-white' : 'bg-white text-gray-700'
                }`}
                aria-label="Toggle traffic"
                title="Traffic Layer"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
                </svg>
              </button>
              
              {/* Legend toggle */}
              <button
                onClick={() => setShowLegend(!showLegend)}
                className={`flex items-center justify-center w-14 h-14 rounded-full shadow-xl hover:shadow-2xl active:scale-95 transition-all ${
                  showLegend ? 'bg-purple-500 text-white' : 'bg-white text-gray-700'
                }`}
                aria-label="Toggle legend"
                title="Legend"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              </button>
            </>
          )}
          
          {/* Current location button - always visible */}
          <button
            onClick={handleRecenterLocation}
            disabled={isRecenteringLocation}
            className="flex items-center justify-center w-14 h-14 bg-blue-500 text-white rounded-full shadow-xl hover:shadow-2xl active:scale-95 transition-all disabled:opacity-50"
            aria-label="Current location"
          >
            {isRecenteringLocation ? (
              <Loader size={22} className="animate-spin" />
            ) : (
              <MapPin size={22} />
            )}
          </button>
        </div>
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

      {/* Legend Panel */}
      {showLegend && isMapLoaded && (
        <div className="absolute top-20 left-4 z-30 bg-card border border-border rounded-lg shadow-xl p-4 max-w-xs">
          <h3 className="text-sm font-bold mb-3 flex items-center gap-2">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
            </svg>
            Map Legend
          </h3>
          
          <div className="space-y-2 text-xs">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full bg-blue-500 border-2 border-white"></div>
              <span>Your Location</span>
            </div>
            
            <div className="border-t border-border my-2"></div>
            <p className="text-[10px] font-semibold text-muted-foreground uppercase">Places</p>
            
            <div className="flex items-center gap-2">
              <span className="text-base">🍴</span>
              <span>Restaurants</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-base">⛽</span>
              <span>Gas Stations</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-base">🏨</span>
              <span>Hotels</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-base">☕</span>
              <span>Cafes</span>
            </div>
            
            <div className="border-t border-border my-2"></div>
            <p className="text-[10px] font-semibold text-muted-foreground uppercase">Road Features</p>
            
            <div className="flex items-center gap-2">
              <span className="text-base">₹</span>
              <span>Toll Plazas</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-base">⚠️</span>
              <span>Speed Cameras</span>
            </div>
            
            {airQualityInfo && (
              <>
                <div className="border-t border-border my-2"></div>
                <p className="text-[10px] font-semibold text-muted-foreground uppercase">Air Quality</p>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded" style={{ 
                    backgroundColor: airQualityInfo.aqi <= 50 ? '#00E400' : 
                                   airQualityInfo.aqi <= 100 ? '#FFFF00' : 
                                   airQualityInfo.aqi <= 150 ? '#FF7E00' : '#FF0000' 
                  }}></div>
                  <span>AQI {airQualityInfo.aqi} - {airQualityInfo.level}</span>
                </div>
              </>
            )}
            
            {weatherInfo && (
              <>
                <div className="border-t border-border my-2"></div>
                <p className="text-[10px] font-semibold text-muted-foreground uppercase">Weather</p>
                <div className="text-xs">{weatherInfo}</div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ETA Display - Position based on chat panel state */}
      {currentETA && currentDistance && (
        <div className={`absolute z-30 bg-white border border-gray-200 rounded-2xl shadow-xl px-4 py-3 transition-all duration-300 ${
          isChatPanelExpanded ? 'bottom-[26rem] right-4' : 'bottom-20 left-4'
        }`}>
          <div className="flex items-center gap-3">
            <div>
              <p className="text-xs text-gray-500 font-medium">ETA</p>
              <p className="text-xl font-bold text-gray-900">{Math.round(currentETA)} min</p>
            </div>
            <div className="h-8 w-px bg-gray-200" />
            <div>
              <p className="text-xs text-gray-500 font-medium">Distance</p>
              <p className="text-xl font-bold text-gray-900">{(currentDistance / 1000).toFixed(1)} km</p>
            </div>
          </div>
        </div>
      )}

      {/* Turn-by-turn panel */}
      {isRouteActive && steps.length > 0 && (
        <TurnByTurnPanel steps={steps} currentIndex={currentStepIndex} userLocation={sourceCoords} />
      )}

      {/* Exit button - Position based on chat panel state */}
      {isRouteActive && (
        <button
          onClick={handleExitDirections}
          className={`absolute z-30 px-4 py-2.5 bg-red-500 hover:bg-red-600 active:bg-red-700 text-white rounded-full shadow-xl transition-all font-semibold text-sm flex items-center gap-2 active:scale-95 ${
            isChatPanelExpanded ? 'bottom-[26rem] left-4' : 'bottom-20 right-4'
          }`}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
          Exit
        </button>
      )}
    </div>
  )
}

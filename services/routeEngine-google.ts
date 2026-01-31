/**
 * RouteEngine for Google Maps
 * Manages routing, waypoints, live updates, and turn-by-turn guidance
 */

import { Preference } from '@/preferences/preferenceStore'
import { DecisionTrace } from '@/types/DecisionTrace'
import {
  evaluatePreferences as evaluatePrefs,
  getPreferenceExplanation,
} from '@/preferences/preferenceEvaluator'
import { getActivePreferences } from '@/preferences/preferenceStore'
import { trackEvent } from '@/lib/analytics'

export interface TurnStep {
  instruction: string
  distance: number // meters
  duration: number // seconds
  maneuver: {
    location: [number, number] // [lng, lat]
    type?: string
    modifier?: string
  }
}

export interface RouteState {
  source: [number, number]
  destination: [number, number]
  destinationName?: string // Store destination name for AI context
  waypoints: [number, number][]
  currentRoute?: google.maps.DirectionsRoute
  currentETA?: number // minutes
  currentDistance?: number // meters
  lastDecisionTrace?: DecisionTrace
  currentSteps?: TurnStep[]
  currentStepIndex?: number
}

export class RouteEngine {
  public map: google.maps.Map
  private apiKey: string
  private routeState: RouteState
  private travelMode: google.maps.TravelMode
  private directionsService: google.maps.DirectionsService
  private directionsRenderer: google.maps.DirectionsRenderer
  private etaUpdateInterval?: NodeJS.Timeout
  private deviationInterval?: NodeJS.Timeout
  private onETAUpdate?: (eta: number, distance: number) => void
  private onStepsUpdate?: (steps: TurnStep[], currentIndex: number) => void
  private deviationHits: number = 0

  constructor(
    map: google.maps.Map,
    source: [number, number],
    destination: [number, number],
    apiKey: string,
    onETAUpdate?: (eta: number, distance: number) => void,
    onStepsUpdate?: (steps: TurnStep[], currentIndex: number) => void,
    initialWaypoints?: Array<[number, number]>,
    destinationName?: string,
    travelMode?: google.maps.TravelMode
  ) {
    if (!apiKey) {
      throw new Error('Google Maps API key is required')
    }

    this.map = map
    this.apiKey = apiKey
    this.onETAUpdate = onETAUpdate
    this.onStepsUpdate = onStepsUpdate
    this.travelMode = travelMode || google.maps.TravelMode.DRIVING
    this.routeState = {
      source,
      destination,
      destinationName,
      waypoints: initialWaypoints || [],
    }

    this.directionsService = new google.maps.DirectionsService()
    this.directionsRenderer = new google.maps.DirectionsRenderer({
      map: this.map,
      suppressMarkers: false,
      polylineOptions: {
        strokeColor: '#4285F4',
        strokeWeight: 6,
        strokeOpacity: 0.85,
      },
    })

    // Initial route calculation
    this.recalculateRoute()

    // Start live ETA updates every 30 seconds
    this.startETAUpdates()

    // Monitor deviation and auto-reroute
    this.startDeviationMonitor()
  }

  /**
   * Recalculate route with optional preferences override
   */
  async recalculateRoute(
    preferences?: { avoidTolls?: boolean; avoidHighways?: boolean },
    travelMode?: google.maps.TravelMode
  ): Promise<void> {
    try {
      console.log('[RouteEngine] recalculateRoute called')
      console.log('[RouteEngine] Source:', this.routeState.source)
      console.log('[RouteEngine] Destination:', this.routeState.destination)
      console.log('[RouteEngine] Waypoints array:', this.routeState.waypoints)
      console.log('[RouteEngine] Waypoints count:', this.routeState.waypoints.length)
      
      const waypoints = this.routeState.waypoints.map((coord) => ({
        location: { lat: coord[1], lng: coord[0] },
        stopover: true,
      }))
      
      console.log('[RouteEngine] Mapped waypoints for Google:', waypoints)

      // Apply preferences from param or get active preferences
      const activePrefs = preferences || this.getActivePreferencesForRoute()

      const request: google.maps.DirectionsRequest = {
        origin: { lat: this.routeState.source[1], lng: this.routeState.source[0] },
        destination: { lat: this.routeState.destination[1], lng: this.routeState.destination[0] },
        waypoints: waypoints.length > 0 ? waypoints : undefined,
        travelMode: travelMode || this.travelMode,
        optimizeWaypoints: false,
        provideRouteAlternatives: false,
        avoidHighways: activePrefs.avoidHighways || false,
        avoidTolls: activePrefs.avoidTolls || false,
      }
      
      console.log('[RouteEngine] DirectionsRequest:', {
        origin: request.origin,
        destination: request.destination,
        waypoints: request.waypoints,
        waypointsCount: waypoints.length
      })

      const result = await this.directionsService.route(request)

      if (result.routes && result.routes.length > 0) {
        const route = result.routes[0]
        this.routeState.currentRoute = route

        // Calculate total duration and distance
        let totalDuration = 0
        let totalDistance = 0
        route.legs.forEach((leg) => {
          if (leg.duration?.value) totalDuration += leg.duration.value
          if (leg.distance?.value) totalDistance += leg.distance.value
        })

        this.routeState.currentETA = totalDuration / 60 // convert to minutes
        this.routeState.currentDistance = totalDistance // meters

        // Extract steps
        const steps = this.extractSteps(route)
        this.routeState.currentSteps = steps
        this.routeState.currentStepIndex = 0

        // Display route on map
        this.directionsRenderer.setDirections(result)

        // Notify callbacks
        if (this.onETAUpdate) {
          this.onETAUpdate(this.routeState.currentETA, this.routeState.currentDistance)
        }
        if (this.onStepsUpdate && steps.length > 0) {
          this.onStepsUpdate(steps, 0)
        }

        trackEvent('route_recalculated', {
          eta_minutes: Math.round(this.routeState.currentETA),
          distance_km: (this.routeState.currentDistance / 1000).toFixed(1),
          waypoints_count: this.routeState.waypoints.length,
          avoid_tolls: activePrefs.avoidTolls,
          avoid_highways: activePrefs.avoidHighways,
        })

        console.log('[RouteEngine] Route calculated:', {
          eta: Math.round(this.routeState.currentETA),
          distance: (this.routeState.currentDistance / 1000).toFixed(1),
          avoidTolls: activePrefs.avoidTolls,
        })
      }
    } catch (error) {
      console.error('[RouteEngine] Error calculating route:', error)
    }
  }

  /**
   * Get route details including toll info
   */
  getRouteDetails() {
    const route = this.routeState.currentRoute
    if (!route) return null

    // Detect if route likely has tolls (rough heuristic based on leg summary_text)
    let likelyHasTolls = false
    route.legs.forEach((leg) => {
      const legSummary = leg.summary?.toLowerCase() || ''
      // Check for toll indicators
      if (legSummary.includes('toll') || legSummary.includes('expressway') || legSummary.includes('highway')) {
        likelyHasTolls = true
      }
    })

    return {
      distance: this.routeState.currentDistance || 0,
      eta: this.routeState.currentETA || 0,
      steps: this.routeState.currentSteps || [],
      likelyHasTolls,
      legCount: route.legs.length,
    }
  }

  /**
   * Get alternative routes for comparison
   */
  async getRouteAlternatives(): Promise<Array<{
    name: string
    duration: number // minutes
    distance: number // meters
    summary: string
    avoidsTolls: boolean
    avoidsHighways: boolean
  }>> {
    try {
      const alternatives = []
      
      // Get default route (current settings)
      const defaultPrefs = this.getActivePreferencesForRoute()
      const defaultRoute = await this.calculateRouteWithPreferences(defaultPrefs)
      if (defaultRoute) {
        alternatives.push({
          name: 'Current Route',
          duration: defaultRoute.eta,
          distance: defaultRoute.distance,
          summary: defaultRoute.summary,
          avoidsTolls: defaultPrefs.avoidTolls,
          avoidsHighways: defaultPrefs.avoidHighways,
        })
      }
      
      // Get toll route (allow tolls, allow highways)
      if (defaultPrefs.avoidTolls || defaultPrefs.avoidHighways) {
        const fastRoute = await this.calculateRouteWithPreferences({ avoidTolls: false, avoidHighways: false })
        if (fastRoute) {
          alternatives.push({
            name: 'Fastest Route',
            duration: fastRoute.eta,
            distance: fastRoute.distance,
            summary: fastRoute.summary,
            avoidsTolls: false,
            avoidsHighways: false,
          })
        }
      }
      
      // Get toll-free route
      if (!defaultPrefs.avoidTolls) {
        const tollFreeRoute = await this.calculateRouteWithPreferences({ avoidTolls: true, avoidHighways: false })
        if (tollFreeRoute) {
          alternatives.push({
            name: 'Toll-Free Route',
            duration: tollFreeRoute.eta,
            distance: tollFreeRoute.distance,
            summary: tollFreeRoute.summary,
            avoidsTolls: true,
            avoidsHighways: false,
          })
        }
      }
      
      // Get scenic route (avoid highways)
      if (!defaultPrefs.avoidsHighways) {
        const scenicRoute = await this.calculateRouteWithPreferences({ avoidTolls: false, avoidHighways: true })
        if (scenicRoute) {
          alternatives.push({
            name: 'Scenic Route',
            duration: scenicRoute.eta,
            distance: scenicRoute.distance,
            summary: scenicRoute.summary,
            avoidsTolls: false,
            avoidsHighways: true,
          })
        }
      }
      
      return alternatives
    } catch (error) {
      console.error('[RouteEngine] Error getting alternatives:', error)
      return []
    }
  }

  /**
   * Calculate route with specific preferences (without displaying)
   */
  private async calculateRouteWithPreferences(preferences: { avoidTolls: boolean; avoidHighways: boolean }): Promise<{
    eta: number
    distance: number
    summary: string
  } | null> {
    try {
      const request: google.maps.DirectionsRequest = {
        origin: { lat: this.routeState.source[1], lng: this.routeState.source[0] },
        destination: { lat: this.routeState.destination[1], lng: this.routeState.destination[0] },
        travelMode: google.maps.TravelMode.DRIVING,
        provideRouteAlternatives: false,
        avoidHighways: preferences.avoidHighways,
        avoidTolls: preferences.avoidTolls,
      }

      const result = await this.directionsService.route(request)

      if (result.routes && result.routes.length > 0) {
        const route = result.routes[0]
        let totalDuration = 0
        let totalDistance = 0
        route.legs.forEach((leg) => {
          if (leg.duration?.value) totalDuration += leg.duration.value
          if (leg.distance?.value) totalDistance += leg.distance.value
        })

        return {
          eta: totalDuration / 60,
          distance: totalDistance,
          summary: route.summary || 'Route',
        }
      }
      return null
    } catch (error) {
      console.error('[RouteEngine] Error calculating route with preferences:', error)
      return null
    }
  }

  /**
   * Get active preferences and convert to route options
   */
  private getActivePreferencesForRoute() {
    const activePrefs = getActivePreferences()
    return {
      avoidTolls: activePrefs.some(p => p.rule === 'avoid_tolls'),
      avoidHighways: activePrefs.some(p => p.rule === 'avoid_highways'),
    }
  }

  /**
   * Extract turn-by-turn steps from route
   */
  private extractSteps(route: google.maps.DirectionsRoute): TurnStep[] {
    const steps: TurnStep[] = []

    route.legs.forEach((leg) => {
      leg.steps.forEach((step) => {
        steps.push({
          instruction: step.instructions.replace(/<[^>]*>/g, ''), // strip HTML
          distance: step.distance?.value || 0,
          duration: step.duration?.value || 0,
          maneuver: {
            location: [
              step.start_location.lng(),
              step.start_location.lat(),
            ],
            type: step.maneuver || 'straight',
          },
        })
      })
    })

    return steps
  }

  /**
   * Start live ETA updates every 30 seconds
   */
  private startETAUpdates(): void {
    this.etaUpdateInterval = setInterval(() => {
      this.recalculateRoute()
    }, 30000)
  }

  /**
   * Stop ETA updates
   */
  stopETAUpdates(): void {
    if (this.etaUpdateInterval) {
      clearInterval(this.etaUpdateInterval)
    }
    if (this.deviationInterval) {
      clearInterval(this.deviationInterval)
    }
  }

  /**
   * Monitor user's location and auto-reroute if deviating
   */
  private startDeviationMonitor(): void {
    this.deviationInterval = setInterval(async () => {
      if (!this.routeState.currentRoute) return

      try {
        const position = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject)
        })

        const userCoords: [number, number] = [
          position.coords.longitude,
          position.coords.latitude,
        ]

        // Check if user is within 100m of route
        const isOnRoute = this.isLocationOnRoute(userCoords, 100)

        if (!isOnRoute) {
          this.deviationHits++
          if (this.deviationHits >= 2) {
            console.log('[RouteEngine] User deviated from route, rerouting...')
            await this.rerouteFromCurrentLocation()
            this.deviationHits = 0
          }
        } else {
          this.deviationHits = 0
          this.updateCurrentStep(userCoords)
        }
      } catch (error) {
        console.error('[RouteEngine] Error in deviation monitor:', error)
      }
    }, 30000) // Check every 30s
  }

  /**
   * Check if location is on route within threshold
   */
  private isLocationOnRoute(coords: [number, number], thresholdMeters: number): boolean {
    if (!this.routeState.currentRoute) return false

    const userLatLng = new google.maps.LatLng(coords[1], coords[0])

    // Check distance to route polyline
    for (const leg of this.routeState.currentRoute.legs) {
      for (const step of leg.steps) {
        const path = step.path
        if (!path) continue

        for (const point of path) {
          const distance = google.maps.geometry.spherical.computeDistanceBetween(
            userLatLng,
            point
          )
          if (distance <= thresholdMeters) {
            return true
          }
        }
      }
    }

    return false
  }

  /**
   * Update current step based on user location
   */
  private updateCurrentStep(userCoords: [number, number]): void {
    if (!this.routeState.currentSteps) return

    const userLatLng = new google.maps.LatLng(userCoords[1], userCoords[0])
    let closestIndex = 0
    let minDistance = Infinity

    this.routeState.currentSteps.forEach((step, index) => {
      const stepLatLng = new google.maps.LatLng(
        step.maneuver.location[1],
        step.maneuver.location[0]
      )
      const distance = google.maps.geometry.spherical.computeDistanceBetween(
        userLatLng,
        stepLatLng
      )

      if (distance < minDistance) {
        minDistance = distance
        closestIndex = index
      }
    })

    if (closestIndex !== this.routeState.currentStepIndex) {
      this.routeState.currentStepIndex = closestIndex
      if (this.onStepsUpdate && this.routeState.currentSteps) {
        this.onStepsUpdate(this.routeState.currentSteps, closestIndex)
      }
    }
  }

  /**
   * Reroute from current user location
   */
  private async rerouteFromCurrentLocation(): Promise<void> {
    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject)
      })

      this.routeState.source = [position.coords.longitude, position.coords.latitude]
      await this.recalculateRoute()

      trackEvent('reroute_triggered', {
        reason: 'deviation_detected',
        eta_minutes: Math.round(this.routeState.currentETA || 0),
      })

      console.log('[RouteEngine] Auto-reroute completed')
    } catch (error) {
      console.error('[RouteEngine] Error during reroute:', error)
    }
  }

  /**
   * Evaluate preferences with DecisionTrace
   */
  async evaluatePreferencesWithTrace(baseETAMinutes: number): Promise<any> {
    const preferences = getActivePreferences()
    
    // Create a basic route context for evaluation
    const routeContext = {
      baseETAMinutes,
      likelyTolled: false,
      mainlyHighway: false,
      hasTraffic: false,
      isShortestPath: true,
      destinationHasPaidParking: false,
    }
    
    const result = evaluatePrefs(preferences, routeContext)
    
    // Convert to trace format for UI
    const trace = {
      appliedPreferences: result.applied.map(rule => ({ rule, impact: 'applied' })),
      overriddenPreferences: result.overridden,
      etaImpactMinutes: Math.round(baseETAMinutes * result.penaltyScore),
      timestamp: Date.now(),
    }
    
    return trace
  }

  /**
   * Clear route from map and reset state
   */
  clearRoute(): void {
    this.directionsRenderer.setDirections({ routes: [] } as any)
    
    // Reset route state to remove active route
    this.routeState.currentRoute = undefined
    this.routeState.currentETA = undefined
    this.routeState.currentDistance = undefined
    this.routeState.currentSteps = undefined
    this.routeState.currentStepIndex = undefined
    this.routeState.lastDecisionTrace = undefined
    
    console.log('[RouteEngine] Route cleared and state reset')
  }

  /**
   * Get current route state
   */
  getState(): RouteState {
    return this.routeState
  }

  /**
   * Add a stop to the route (search nearby POI and add as waypoint)
   */
  async addStop(category: string): Promise<{ success: boolean; message: string }> {
    try {
      if (!this.routeState.currentRoute) {
        return { success: false, message: 'No active route' }
      }

      console.log('[RouteEngine] Searching for:', category)

      // Get midpoint of current route for search center
      const midLeg = Math.floor(this.routeState.currentRoute.legs.length / 2)
      const midStep = Math.floor(this.routeState.currentRoute.legs[midLeg].steps.length / 2)
      const midPoint = this.routeState.currentRoute.legs[midLeg].steps[midStep].start_location

      console.log('[RouteEngine] Search center:', { lat: midPoint.lat(), lng: midPoint.lng() })

      // Use Places API via server endpoint instead of client-side service
      const params = new URLSearchParams({
        query: category,
        lat: midPoint.lat().toString(),
        lng: midPoint.lng().toString(),
        radius: '5000',
      })

      const response = await fetch(`/api/places-search?${params.toString()}`)
      const data = await response.json()

      console.log('[RouteEngine] Places search response:', data)

      if (!data.results || data.results.length === 0) {
        return { success: false, message: `No ${category} found nearby the route` }
      }

      // Add first result as waypoint
      const place = data.results[0]
      const location = place.geometry?.location

      if (!location) {
        return { success: false, message: 'Could not find location for the place' }
      }

      const newWaypoint: [number, number] = [location.lng, location.lat]
      this.routeState.waypoints.push(newWaypoint)

      console.log('[RouteEngine] Added waypoint:', newWaypoint)

      // Recalculate route with new waypoint
      await this.recalculateRoute()

      trackEvent('stop_added', {
        category: category,
        place_name: place.name,
        waypoints_count: this.routeState.waypoints.length,
      })

      return {
        success: true,
        message: `Added ${place.name} to your route`,
      }
    } catch (error) {
      console.error('[RouteEngine] Error adding stop:', error)
      return { success: false, message: 'Failed to add stop to route' }
    }
  }

  /**
   * Correct route based on user feedback (placeholder for future implementation)
   */
  async correctRoute(correctionType: string): Promise<{ success: boolean; message: string }> {
    console.log('[RouteEngine] Route correction:', correctionType)
    // For now, just acknowledge the correction
    // In production, this would update route based on actual user path taken
    return {
      success: true,
      message: `Got it, you took the ${correctionType}. I'll remember that.`,
    }
  }

  /**
   * Update route visual styling based on conditions
   * Colors: Green (good), Yellow (moderate), Orange (poor), Red (bad)
   */
  updateRouteStyle(options: {
    roadQuality?: number // 0-10 score
    trafficLevel?: 'light' | 'moderate' | 'heavy' | 'severe'
    hasWarnings?: boolean
  }): void {
    let strokeColor = '#4285F4' // Default Google blue
    let strokeWeight = 6
    let strokeOpacity = 0.85

    // Traffic-based coloring (priority)
    if (options.trafficLevel) {
      switch (options.trafficLevel) {
        case 'light':
          strokeColor = '#00C853' // Green
          break
        case 'moderate':
          strokeColor = '#FFB300' // Amber
          break
        case 'heavy':
          strokeColor = '#FF6D00' // Deep Orange
          break
        case 'severe':
          strokeColor = '#D50000' // Red
          strokeWeight = 7
          break
      }
    }

    // Road quality overlay (if no severe traffic)
    if (options.roadQuality !== undefined && options.trafficLevel !== 'severe') {
      if (options.roadQuality >= 8) {
        strokeColor = '#00C853' // Excellent
      } else if (options.roadQuality >= 6) {
        strokeColor = '#4285F4' // Good (default)
      } else if (options.roadQuality >= 4) {
        strokeColor = '#FFB300' // Fair
      } else {
        strokeColor = '#FF6D00' // Poor
      }
    }

    // Warnings indicator (dashed line)
    if (options.hasWarnings) {
      strokeOpacity = 0.7
      strokeWeight = 7
    }

    // Update the renderer
    this.directionsRenderer.setOptions({
      polylineOptions: {
        strokeColor,
        strokeWeight,
        strokeOpacity,
      },
    })

    console.log(`[RouteEngine] Route style updated:`, { strokeColor, strokeWeight, strokeOpacity, ...options })
  }
}

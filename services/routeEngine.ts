import mapboxgl from 'mapbox-gl'
import { drawRoute } from './mapbox'
import GeoJSON from 'geojson'
import { Preference } from '@/preferences/preferenceStore'
import { DecisionTrace } from '@/types/DecisionTrace'
import {
  evaluatePreferences as evaluatePrefs,
  getPreferenceExplanation,
} from '@/preferences/preferenceEvaluator'
import { getActivePreferences } from '@/preferences/preferenceStore'
import { trackEvent } from '@/lib/analytics'

export interface Waypoint {
  coordinates: [number, number]
  type: 'source' | 'intermediate' | 'destination'
  label?: string
}

export interface RouteState {
  source: [number, number]
  destination: [number, number]
  waypoints: Waypoint[]
  currentRoute?: GeoJSON.Feature
  currentETA?: number // in minutes
  currentDistance?: number // in meters
  lastDecisionTrace?: DecisionTrace
  currentSteps?: TurnStep[]
  currentStepIndex?: number
}

export interface TurnStep {
  instruction: string
  distance: number
  duration: number
  maneuver: {
    location: [number, number]
    type?: string
    modifier?: string
  }
}

export interface POIRankingScore {
  poi: any
  detourScore: number // 0-100, lower is better (highest weight: 50%)
  distanceScore: number // 0-100, lower is better (weight: 20%)
  ratingScore: number // 0-100, higher is better (weight: 15%)
  openScore: number // 0 or 100 (weight: 10%)
  turnComplexityScore: number // 0-100, lower is better (weight: 5%)
  finalScore: number
  breakdown: string
}

/**
 * RouteEngine manages route state and modifications
 * Handles waypoint insertion, route recalculation, and intelligent routing
 */
export class RouteEngine {
  private routeState: RouteState
  private map: mapboxgl.Map
  private mapboxToken: string
  private etaUpdateInterval?: NodeJS.Timeout
  private onETAUpdate?: (eta: number, distance: number) => void
  private onStepsUpdate?: (steps: TurnStep[], currentIndex: number) => void
  private deviationInterval?: NodeJS.Timeout
  private deviationHits: number = 0

  constructor(
    map: mapboxgl.Map,
    source: [number, number],
    destination: [number, number],
    token: string,
    onETAUpdate?: (eta: number, distance: number) => void,
    onStepsUpdate?: (steps: TurnStep[], currentIndex: number) => void
  ) {
    if (!token) {
      throw new Error('Mapbox token is required for RouteEngine')
    }
    this.map = map
    this.mapboxToken = token
    this.onETAUpdate = onETAUpdate
    this.onStepsUpdate = onStepsUpdate
    this.routeState = {
      source,
      destination,
      waypoints: [],
    }
    // Start live ETA updates every 30 seconds
    this.startETAUpdates()
    // Monitor deviation and auto-reroute
    this.startDeviationMonitor()
  }

  /**
   * Ranks stops using intelligent scoring system
   * Considers: detour time, distance, ratings, open status, turn complexity
   * 
   * Scoring weights (MVP):
   * - Detour time: 50% (most critical)
   * - Distance from route: 20%
   * - Rating/popularity: 15%
   * - Currently open: 10%
   * - Turn complexity: 5%
   */
  private async rankStops(pois: any[]): Promise<POIRankingScore[]> {
    if (!pois || pois.length === 0) return []

    const scores: POIRankingScore[] = []
    const detourCosts: number[] = []

    // Calculate detour cost for all candidates first (for normalization)
    for (const poi of pois) {
      const cost = await this.calculateDetourCost(poi.geometry.coordinates)
      detourCosts.push(cost)
    }

    const maxDetourCost = Math.max(...detourCosts)
    const minDetourCost = Math.min(...detourCosts)

    // Score each POI
    for (let i = 0; i < pois.length; i++) {
      const poi = pois[i]
      const detourCost = detourCosts[i]

      // 1. Detour Score (0-100, lower is better - normalized)
      // Invert so lower cost = higher score
      const detourScoreRaw = (detourCost - minDetourCost) / (maxDetourCost - minDetourCost + 1)
      const detourScore = 100 - detourScoreRaw * 100

      // 2. Distance Score (0-100, lower is better)
      // Extract relevance/proximity from API response
      const relevance = poi.relevance || 0.5
      const distanceScore = Math.max(0, Math.min(100, relevance * 100))

      // 3. Rating Score (0-100, higher is better)
      // Mapbox Geocoding API includes text prominence; use as proxy for quality
      // Places with higher prominence are typically better-rated
      const properties = poi.properties || {}
      const popularity = properties.popularity || 0.5
      const ratingScore = Math.max(0, Math.min(100, popularity * 100))

      // 4. Open Status Score (0 or 100)
      // Mapbox API doesn't provide real-time open status in geocoding
      // For MVP: assume most places are open (100)
      // TODO: Integrate with business hours API later
      const openScore = 100

      // 5. Turn Complexity Score (0-100, lower is better)
      // Check if POI requires sharp U-turn from current route
      const routeCoordinates = this.getRouteCoordinates()
      let turnComplexityScore = 50 // neutral default
      if (routeCoordinates && routeCoordinates.length > 2) {
        const isUTurn = this.estimateUTurnComplexity(
          routeCoordinates,
          poi.geometry.coordinates
        )
        turnComplexityScore = isUTurn ? 20 : 80 // penalize U-turns
      }

      // Calculate weighted final score
      // Weights: detour (50%), distance (20%), rating (15%), open (10%), turn (5%)
      const finalScore =
        detourScore * 0.5 +
        distanceScore * 0.2 +
        ratingScore * 0.15 +
        openScore * 0.1 +
        turnComplexityScore * 0.05

      const breakdown = `"${poi.text}": Detour=${detourScore.toFixed(0)}/100 | Distance=${distanceScore.toFixed(0)}/100 | Rating=${ratingScore.toFixed(0)}/100 | Open=${openScore}/100 | Turn=${turnComplexityScore.toFixed(0)}/100 → Final=${finalScore.toFixed(2)}`

      scores.push({
        poi,
        detourScore: detourCost,
        distanceScore,
        ratingScore,
        openScore,
        turnComplexityScore,
        finalScore,
        breakdown,
      })
    }

    // Sort by final score (descending - higher is better)
    return scores.sort((a, b) => b.finalScore - a.finalScore)
  }

  /**
   * Estimates turn complexity using bearing calculations
   * Returns true if POI requires sharp turn (>135°) or U-turn (>150°)
   */
  private estimateUTurnComplexity(
    routeCoordinates: [number, number][],
    poiCoord: [number, number]
  ): boolean {
    if (routeCoordinates.length < 10) return false

    // Find nearest point on route to POI
    let nearestIndex = 0
    let minDist = Infinity
    for (let i = 0; i < routeCoordinates.length; i++) {
      const dist = this.haversineDistance(routeCoordinates[i], poiCoord)
      if (dist < minDist) {
        minDist = dist
        nearestIndex = i
      }
    }

    // Get bearing from route at nearest point
    const prevIndex = Math.max(0, nearestIndex - 5)
    const nextIndex = Math.min(routeCoordinates.length - 1, nearestIndex + 5)
    
    const routeBearing = this.calculateBearing(
      routeCoordinates[prevIndex],
      routeCoordinates[nextIndex]
    )
    
    const poiBearing = this.calculateBearing(
      routeCoordinates[nearestIndex],
      poiCoord
    )

    // Calculate angle difference
    let angleDiff = Math.abs(poiBearing - routeBearing)
    if (angleDiff > 180) angleDiff = 360 - angleDiff

    // U-turn if angle > 135 degrees
    return angleDiff > 135
  }

  /**
   * Calculate bearing between two points in degrees
   */
  private calculateBearing(
    from: [number, number],
    to: [number, number]
  ): number {
    const lon1 = (from[0] * Math.PI) / 180
    const lat1 = (from[1] * Math.PI) / 180
    const lon2 = (to[0] * Math.PI) / 180
    const lat2 = (to[1] * Math.PI) / 180

    const dLon = lon2 - lon1
    const y = Math.sin(dLon) * Math.cos(lat2)
    const x =
      Math.cos(lat1) * Math.sin(lat2) -
      Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon)

    let bearing = (Math.atan2(y, x) * 180) / Math.PI
    return (bearing + 360) % 360
  }

  /**
   * Calculate distance between two points using Haversine formula
   */
  private haversineDistance(
    coord1: [number, number],
    coord2: [number, number]
  ): number {
    const R = 6371e3 // Earth radius in meters
    const lat1 = (coord1[1] * Math.PI) / 180
    const lat2 = (coord2[1] * Math.PI) / 180
    const dLat = ((coord2[1] - coord1[1]) * Math.PI) / 180
    const dLon = ((coord2[0] - coord1[0]) * Math.PI) / 180

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2)

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
    return R * c
  }

  /**
   * Adds a stop (intermediate waypoint) to the route
   * Finds best POI within route buffer and inserts it
   * Enhanced with larger search radius
   */
  async addStop(
    category: string,
    bufferDistance: number = 1500 // Increased from 500m to 1500m
  ): Promise<{
    success: boolean
    poi?: any
    detourCost?: number
    message: string
  }> {
    try {
      // Get current route polyline coordinates
      const routeCoordinates = this.getRouteCoordinates()
      if (!routeCoordinates || routeCoordinates.length === 0) {
        return {
          success: false,
          message: 'No active route found',
        }
      }

      // Find midpoint of route to search for POIs
      const midpoint = routeCoordinates[Math.floor(routeCoordinates.length / 2)]

      // Query Mapbox Places API for POIs
      const pois = await this.queryPlacesAPI(
        midpoint,
        category,
        bufferDistance
      )

      if (!pois || pois.length === 0) {
        return {
          success: false,
          message: `No ${category} found near your route`,
        }
      }

      // Rank POIs using intelligent scoring system
      const rankedPOIs = await this.rankStops(pois)
      
      if (!rankedPOIs || rankedPOIs.length === 0) {
        return {
          success: false,
          message: `No suitable ${category} found`,
        }
      }

      const bestRankedPOI = rankedPOIs[0]
      const detourCost = bestRankedPOI.detourScore

      // Log ranking breakdown for debugging
      console.log('[v0] Stop ranking breakdown:', bestRankedPOI.breakdown)
      console.log('[v0] Top 3 options:', rankedPOIs.slice(0, 3).map(p => ({
        name: p.poi.text,
        score: p.finalScore.toFixed(2),
      })))

      // Insert waypoint
      await this.insertWaypoint(bestRankedPOI.poi.geometry.coordinates, category)

      // Recalculate route
      await this.recalculateRoute()

      // Estimate delay (simplified: 1 min per km detour)
      const delayMinutes = Math.round(detourCost / 1000)

      // Build detailed message with reasoning
      const message = `I picked "${bestRankedPOI.poi.text}" with minimal detour and ${
        bestRankedPOI.ratingScore > 70 ? 'great ratings' : 'good availability'
      }. Arrival delayed by ${delayMinutes} min.`

      return {
        success: true,
        poi: bestRankedPOI.poi,
        detourCost,
        message,
      }
    } catch (error) {
      console.error('[v0] Error adding stop:', error)
      return {
        success: false,
        message: 'Failed to add stop to route',
      }
    }
  }

  /**
   * Corrects route by locking position to nearest road segment
   * Useful for handling flyovers and GPS inaccuracies
   */
  async correctRoute(correctionType: string): Promise<{
    success: boolean
    message: string
  }> {
    try {
      // Get user's current position (approximate center of map)
      const center = this.map.getCenter()
      const userPosition: [number, number] = [center.lng, center.lat]

      // Snap to nearest road using Mapbox Map Matching API
      const snappedPosition = await this.snapToRoad(userPosition)

      if (!snappedPosition) {
        return {
          success: false,
          message: 'Could not snap to road',
        }
      }

      // Update source to snapped position
      this.routeState.source = snappedPosition

      // Recalculate route from corrected position
      await this.recalculateRoute()

      return {
        success: true,
        message: `Route corrected to ${correctionType}`,
      }
    } catch (error) {
      console.error('[v0] Error correcting route:', error)
      return {
        success: false,
        message: 'Failed to correct route',
      }
    }
  }

  /**
   * Inserts a waypoint and updates route state
   */
  private async insertWaypoint(
    coordinates: [number, number],
    label: string
  ): Promise<void> {
    this.routeState.waypoints.push({
      coordinates,
      type: 'intermediate',
      label,
    })
  }

  /**
   * Recalculates route through all waypoints
   * Enhanced with ETA tracking and decision evaluation
   */
  private async recalculateRoute(): Promise<void> {
    try {
      // Build waypoint string for Directions API
      let coordinatesStr = `${this.routeState.source[0]},${this.routeState.source[1]}`

      for (const waypoint of this.routeState.waypoints) {
        coordinatesStr += `;${waypoint.coordinates[0]},${waypoint.coordinates[1]}`
      }

      coordinatesStr += `;${this.routeState.destination[0]},${this.routeState.destination[1]}`

      // Fetch updated route with traffic and annotations
      const url = `https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${coordinatesStr}?steps=true&geometries=geojson&annotations=congestion,maxspeed&access_token=${this.mapboxToken}`

      const response = await fetch(url)
      if (!response.ok) throw new Error('Directions API error')

      const data = await response.json()
      if (!data.routes || data.routes.length === 0) {
        throw new Error('No route found')
      }

      const route = data.routes[0]
      this.routeState.currentRoute = {
        type: 'Feature',
        geometry: route.geometry,
        properties: {},
      }

      // Update ETA and distance
      const etaMinutes = route.duration / 60
      const distanceMeters = route.distance
      
      this.routeState.currentETA = etaMinutes
      this.routeState.currentDistance = distanceMeters

      // Extract turn-by-turn steps
      const legs = route.legs || []
      const steps: TurnStep[] = []
      for (const leg of legs) {
        for (const step of leg.steps || []) {
          steps.push({
            instruction: step?.maneuver?.instruction || step?.name || 'Continue',
            distance: step?.distance || 0,
            duration: step?.duration || 0,
            maneuver: {
              location: step?.maneuver?.location || [this.routeState.source[0], this.routeState.source[1]],
              type: step?.maneuver?.type,
              modifier: step?.maneuver?.modifier,
            },
          })
        }
      }
      this.routeState.currentSteps = steps
      // Initialize current step to the first
      this.routeState.currentStepIndex = 0
      if (this.onStepsUpdate) {
        this.onStepsUpdate(steps, 0)
      }

      // Evaluate preferences and create decision trace
      await this.evaluatePreferencesWithTrace(etaMinutes)

      // Update map with new route
      this.updateMapRoute(route.geometry.coordinates)

      // Notify ETA callback
      if (this.onETAUpdate) {
        this.onETAUpdate(etaMinutes, distanceMeters)
      }

      console.log('[v0] Route recalculated successfully', {
        eta: `${Math.round(etaMinutes)} min`,
        distance: `${(distanceMeters / 1000).toFixed(1)} km`,
      })
      // Structured analytics
      trackEvent('route_recalculated', {
        eta_minutes: Math.round(etaMinutes),
        distance_km: Number((distanceMeters / 1000).toFixed(1)),
        steps: steps.length,
      })
    } catch (error) {
      console.error('[v0] Error recalculating route:', error)
      throw error
    }
  }

  /**
   * Start live ETA updates
   * Polls current location and recalculates ETA every 30 seconds
   */
  private startETAUpdates(): void {
    // Initial update after 5 seconds
    setTimeout(() => this.updateLiveETA(), 5000)

    // Then every 30 seconds
    this.etaUpdateInterval = setInterval(() => {
      this.updateLiveETA()
    }, 30000)
  }

  /**
   * Update ETA based on current location
   */
  private async updateLiveETA(): Promise<void> {
    try {
      // Get current map center as proxy for user location
      const center = this.map.getCenter()
      const currentLocation: [number, number] = [center.lng, center.lat]

      // Build route from current location to destination
      let coordinatesStr = `${currentLocation[0]},${currentLocation[1]}`

      for (const waypoint of this.routeState.waypoints) {
        coordinatesStr += `;${waypoint.coordinates[0]},${waypoint.coordinates[1]}`
      }

      coordinatesStr += `;${this.routeState.destination[0]},${this.routeState.destination[1]}`

      // Fetch updated route with traffic
      const url = `https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${coordinatesStr}?access_token=${this.mapboxToken}`

      const response = await fetch(url)
      if (!response.ok) return

      const data = await response.json()
      const route = data.routes?.[0]
      
      if (route) {
        const etaMinutes = route.duration / 60
        const distanceMeters = route.distance

        // Update state
        this.routeState.currentETA = etaMinutes
        this.routeState.currentDistance = distanceMeters

        // Update current step based on proximity to maneuvers
        this.updateCurrentStep([currentLocation[0], currentLocation[1]])

        // Notify callback
        if (this.onETAUpdate) {
          this.onETAUpdate(etaMinutes, distanceMeters)
        }

        console.log('[v0] Live ETA updated:', {
          eta: `${Math.round(etaMinutes)} min`,
          distance: `${(distanceMeters / 1000).toFixed(1)} km`,
        })
      }
    } catch (error) {
      console.error('[v0] Error updating live ETA:', error)
    }
  }

  /**
   * Stop live ETA updates (cleanup)
   */
  stopETAUpdates(): void {
    if (this.etaUpdateInterval) {
      clearInterval(this.etaUpdateInterval)
      this.etaUpdateInterval = undefined
    }
    if (this.deviationInterval) {
      clearInterval(this.deviationInterval)
      this.deviationInterval = undefined
    }
  }

  /**
   * Monitor deviation from current route and auto-reroute
   */
  private startDeviationMonitor(): void {
    this.deviationInterval = setInterval(() => {
      try {
        const coords = this.getRouteCoordinates()
        if (!coords || coords.length === 0) return
        const center = this.map.getCenter()
        const user: [number, number] = [center.lng, center.lat]

        // Find nearest route coordinate
        let min = Infinity
        for (let i = 0; i < coords.length; i += 10) {
          const d = this.haversineDistance(coords[i], user)
          if (d < min) min = d
        }

        // If user is > 75m away from the route, count a deviation hit
        if (min > 75) {
          this.deviationHits += 1
        } else {
          this.deviationHits = 0
        }

        // Trigger reroute after 2 consecutive hits (~60s)
        if (this.deviationHits >= 2) {
          this.deviationHits = 0
          this.rerouteFromCurrentLocation()
        }
      } catch (err) {
        // swallow
      }
    }, 30000)
  }

  /**
   * Reroute starting from current location
   */
  private async rerouteFromCurrentLocation(): Promise<void> {
    try {
      const center = this.map.getCenter()
      const current: [number, number] = [center.lng, center.lat]
      this.routeState.source = current

      trackEvent('auto_reroute_triggered', {
        reason: 'deviation_detected',
      })

      await this.recalculateRoute()
    } catch (error) {
      console.error('[v0] Error in auto-reroute:', error)
    }
  }

  /**
   * Update current step index based on nearest maneuver
   */
  private updateCurrentStep(current: [number, number]): void {
    const steps = this.routeState.currentSteps || []
    if (steps.length === 0) return

    let nearest = 0
    let min = Infinity
    for (let i = 0; i < steps.length; i++) {
      const d = this.haversineDistance(steps[i].maneuver.location, current)
      if (d < min) {
        min = d
        nearest = i
      }
    }
    this.routeState.currentStepIndex = nearest
    if (this.onStepsUpdate) this.onStepsUpdate(steps, nearest)
  }

  /**
   * Updates map visualization with new route
   */
  private updateMapRoute(coordinates: [number, number][]): void {
    const source = this.map.getSource('route') as mapboxgl.GeoJSONSource
    if (source) {
      source.setData({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates,
        },
        properties: {},
      })

      // Fit map to new route
      const bounds = this.calculateBounds(coordinates)
      this.map.fitBounds(bounds, { padding: 50, duration: 1000 })
    }
  }

  /**
   * Queries Mapbox Places API for POIs in a category
   * Enhanced with larger search radius and more results
   * Optimized for Indian locations
   */
  private async queryPlacesAPI(
    center: [number, number],
    query: string,
    radiusMeters: number
  ): Promise<any[]> {
    try {
      // Increased limit from 5 to 15 for better options
      // Added bbox to constrain search area
      const radiusInDegrees = radiusMeters / 111000 // roughly convert meters to degrees
      const bbox = `${center[0] - radiusInDegrees},${center[1] - radiusInDegrees},${center[0] + radiusInDegrees},${center[1] + radiusInDegrees}`
      
      // Add country bias for India
      const countryParam = '&country=IN'
      
      const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json?proximity=${center[0]},${center[1]}&bbox=${bbox}${countryParam}&limit=15&access_token=${this.mapboxToken}`

      const response = await fetch(url)
      if (!response.ok) throw new Error('Places API error')

      const data = await response.json()
      return data.features || []
    } catch (error) {
      console.error('[v0] Error querying places:', error)
      return []
    }
  }

  /**
   * Calculates actual detour cost using Mapbox Matrix API
   * Compares direct route vs route with POI stopover
   */
  private async calculateDetourCost(poi: [number, number]): Promise<number> {
    try {
      // Build coordinates string: source -> poi -> destination
      const withDetour = `${this.routeState.source[0]},${this.routeState.source[1]};${poi[0]},${poi[1]};${this.routeState.destination[0]},${this.routeState.destination[1]}`
      const directRoute = `${this.routeState.source[0]},${this.routeState.source[1]};${this.routeState.destination[0]},${this.routeState.destination[1]}`
      
      // Get both routes
      const [detourResponse, directResponse] = await Promise.all([
        fetch(`https://api.mapbox.com/directions/v5/mapbox/driving/${withDetour}?access_token=${this.mapboxToken}`),
        fetch(`https://api.mapbox.com/directions/v5/mapbox/driving/${directRoute}?access_token=${this.mapboxToken}`)
      ])

      if (!detourResponse.ok || !directResponse.ok) {
        throw new Error('Matrix API error')
      }

      const detourData = await detourResponse.json()
      const directData = await directResponse.json()

      const detourDistance = detourData.routes?.[0]?.distance || 0
      const directDistance = directData.routes?.[0]?.distance || 0

      // Return additional distance in meters
      return Math.max(0, detourDistance - directDistance)
    } catch (error) {
      console.error('[v0] Error calculating detour cost:', error)
      // Fallback to direct distance
      const dx = poi[0] - this.routeState.source[0]
      const dy = poi[1] - this.routeState.source[1]
      return Math.sqrt(dx * dx + dy * dy) * 111000
    }
  }

  /**
   * Snaps a coordinate to the nearest road
   */
  private async snapToRoad(
    coordinates: [number, number]
  ): Promise<[number, number] | null> {
    try {
      const url = `https://api.mapbox.com/matching/v5/mapbox/driving/${coordinates[0]},${coordinates[1]}?access_token=${this.mapboxToken}`

      const response = await fetch(url)
      if (!response.ok) return null

      const data = await response.json()
      if (data.matchings && data.matchings.length > 0) {
        const matched = data.matchings[0]
        const location = matched.location
        return [location[0], location[1]]
      }

      return null
    } catch (error) {
      console.error('[v0] Error snapping to road:', error)
      return null
    }
  }

  /**
   * Gets current route coordinates from map
   */
  private getRouteCoordinates(): [number, number][] {
    const source = this.map.getSource('route') as mapboxgl.GeoJSONSource
    if (!source) return []

    try {
      const data = source._data as any
      if (data?.geometry?.coordinates) {
        return data.geometry.coordinates
      }
    } catch {
      return []
    }

    return []
  }

  /**
   * Calculates bounding box from coordinates
   */
  private calculateBounds(
    coordinates: [number, number][]
  ): [[number, number], [number, number]] {
    let minLng = coordinates[0][0]
    let minLat = coordinates[0][1]
    let maxLng = coordinates[0][0]
    let maxLat = coordinates[0][1]

    for (const coord of coordinates) {
      minLng = Math.min(minLng, coord[0])
      minLat = Math.min(minLat, coord[1])
      maxLng = Math.max(maxLng, coord[0])
      maxLat = Math.max(maxLat, coord[1])
    }

    return [
      [minLng, minLat],
      [maxLng, maxLat],
    ]
  }

  /**
   * Returns current route state
   */
  getState(): RouteState {
    return this.routeState
  }

  /**
   * Evaluates route against active user preferences
   * Returns DecisionTrace with full decision explanation
   */
  async evaluatePreferencesWithTrace(
    baseETAMinutes: number
  ): Promise<DecisionTrace> {
    const prefs = getActivePreferences()
    
    // Get route characteristics for evaluation
    const routeCharacteristics = await this.getRouteCharacteristics()

    // Use the new preference evaluator
    const evaluation = evaluatePrefs(prefs, {
      baseETAMinutes,
      ...routeCharacteristics,
    })

    // Build DecisionTrace
    const trace: DecisionTrace = {
      appliedPreferences: evaluation.applied,
      overriddenPreferences: evaluation.overridden,
      etaImpactMinutes: Math.round(baseETAMinutes * evaluation.penaltyScore),
      timestamp: Date.now(),
      debug: {
        baseETAMinutes,
        adjustedETAMinutes: baseETAMinutes * (1 + evaluation.penaltyScore),
        penaltyScores: Object.fromEntries(evaluation.breakdown),
      },
    }

    // Store in route state
    this.routeState.lastDecisionTrace = trace

    // Log decision for transparency
    console.log('[v0] DecisionTrace:', {
      applied: trace.appliedPreferences,
      overridden: trace.overriddenPreferences.map((o) => `${o.rule}: ${o.reason}`),
      etaImpact: `+${trace.etaImpactMinutes} min`,
    })

    return trace
  }

  /**
   * Get route characteristics for preference evaluation
   * Enhanced with real traffic data and toll information
   */
  private async getRouteCharacteristics(): Promise<{
    likelyTolled: boolean
    mainlyHighway: boolean
    hasTraffic: boolean
    isShortestPath: boolean
    destinationHasPaidParking: boolean
  }> {
    const coords = this.getRouteCoordinates()
    
    // Get traffic data from Mapbox
    const hasTraffic = await this.checkTrafficOnRoute()
    
    // Check for tolls using route data
    const likelyTolled = await this.checkTollsOnRoute()
    
    // Check if route uses highways
    const mainlyHighway = this.routeUsesHighways()
    
    // For MVP: assume current route is shortest
    const isShortestPath = true
    
    // Check parking at destination
    const destinationHasPaidParking = await this.checkPaidParkingAtDestination()

    return {
      likelyTolled,
      mainlyHighway,
      hasTraffic,
      isShortestPath,
      destinationHasPaidParking,
    }
  }

  /**
   * Check for traffic congestion on route using Mapbox Traffic API
   */
  private async checkTrafficOnRoute(): Promise<boolean> {
    try {
      const coords = this.getRouteCoordinates()
      if (!coords || coords.length === 0) return false

      // Build coordinates string for traffic-aware routing
      let coordinatesStr = coords
        .filter((_, i) => i % 10 === 0) // Sample every 10th point
        .map((c) => `${c[0]},${c[1]}`)
        .join(';')

      // Use Mapbox Directions API with traffic annotations
      const url = `https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${coordinatesStr}?annotations=congestion&access_token=${this.mapboxToken}`

      const response = await fetch(url)
      if (!response.ok) return false

      const data = await response.json()
      const route = data.routes?.[0]
      
      // Check congestion annotations
      const congestion = route?.legs?.[0]?.annotation?.congestion || []
      const heavyCongestion = congestion.filter((c: string) => 
        c === 'heavy' || c === 'severe'
      ).length

      // Consider traffic if >20% of route is congested
      return heavyCongestion / congestion.length > 0.2
    } catch (error) {
      console.error('[v0] Error checking traffic:', error)
      return false
    }
  }

  /**
   * Check if route includes toll roads using Mapbox Directions API
   * Enhanced for Indian National Highways and toll plazas
   */
  private async checkTollsOnRoute(): Promise<boolean> {
    try {
      const coords = this.getRouteCoordinates()
      if (!coords || coords.length === 0) return false

      // Sample route points
      const start = coords[0]
      const end = coords[coords.length - 1]
      
      // Get route with toll information
      const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${start[0]},${start[1]};${end[0]},${end[1]}?steps=true&annotations=maxspeed,toll&access_token=${this.mapboxToken}`

      const response = await fetch(url)
      if (!response.ok) return false

      const data = await response.json()
      const route = data.routes?.[0]
      
      // Check for toll annotations or motorway_link road types
      const legs = route?.legs || []
      for (const leg of legs) {
        const steps = leg.steps || []
        for (const step of steps) {
          // Check if step includes toll information
          if (step.toll_collection) return true
          
          // Check road class for toll indicators
          const roadClass = step.intersections?.[0]?.classes || []
          if (roadClass.includes('toll')) return true
          
          // Check for Indian National Highway indicators (NH prefix)
          const roadName = step.name || ''
          if (roadName.match(/NH\s*\d+|National Highway/i)) {
            // Most major NHs in India have tolls
            return true
          }
        }
      }

      return false
    } catch (error) {
      console.error('[v0] Error checking tolls:', error)
      return false
    }
  }

  /**
   * Check if route mainly uses highways
   */
  private routeUsesHighways(): boolean {
    // This would analyze route data for road types
    // For MVP: heuristic based on route length and point density
    const coords = this.getRouteCoordinates()
    if (!coords || coords.length === 0) return false

    // Highways have fewer points per distance (straighter)
    const distance = this.routeState.currentDistance || 0
    const pointsPerKm = (coords.length / distance) * 1000
    
    // Highways typically have <50 points per km
    return pointsPerKm < 50
  }

  /**
   * Check if destination has paid parking
   * Enhanced with geocoding reverse lookup
   * Focused on major Indian cities
   */
  private async checkPaidParkingAtDestination(): Promise<boolean> {
    try {
      const dest = this.routeState.destination
      
      // Reverse geocode destination to get context
      const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${dest[0]},${dest[1]}.json?types=poi,address&access_token=${this.mapboxToken}`
      
      const response = await fetch(url)
      if (!response.ok) return false

      const data = await response.json()
      const feature = data.features?.[0]
      
      // Check context for urban/commercial areas
      const context = feature?.context || []
      const place = context.find((c: any) => c.id?.startsWith('place'))
      
      // Major Indian cities with paid parking in commercial areas
      const majorIndianCities = [
        'Mumbai', 'Delhi', 'Bangalore', 'Bengaluru', 'Hyderabad', 
        'Chennai', 'Kolkata', 'Pune', 'Ahmedabad', 'Gurgaon', 
        'Noida', 'Navi Mumbai', 'Thane', 'Kochi', 'Chandigarh'
      ]
      
      if (place && majorIndianCities.some(city => 
        place.text?.includes(city) || place.text_en?.includes(city)
      )) {
        return true
      }

      // Check POI category
      const category = feature?.properties?.category
      if (category?.includes('commercial') || 
          category?.includes('downtown') || 
          category?.includes('mall') ||
          category?.includes('shopping')) {
        return true
      }

      return false
    } catch (error) {
      console.error('[v0] Error checking parking:', error)
      return false
    }
  }
}

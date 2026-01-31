/**
 * Context Builder for Intelligent AI Copilot
 * Provides rich, contextual information to Gemini for intelligent decision-making
 * 
 * UPGRADED: Now includes enriched route data from multiple sources:
 * - Google Maps (traffic, places)
 * - OpenStreetMap (road characteristics)
 * - Static datasets (tolls, speed cameras)
 * - Real-time APIs (weather, incidents)
 */

import { RouteEngine } from '@/services/routeEngine-google'
import { getActivePreferences, getTemporaryPreferences, getPersistentPreferences } from '@/preferences/preferenceStore'
import { enrichRouteData, EnrichedRouteData, formatEnrichedDataForAI } from './dataEnrichment'

export interface NavigationContext {
  // Location & Route
  currentLocation?: [number, number]
  destination?: [number, number]
  destinationName?: string
  isNavigating: boolean
  
  // Trip Progress
  distanceRemaining?: number // meters
  etaMinutes?: number
  distanceTraveled?: number // meters
  drivingTimeMinutes?: number
  progressPercentage?: number
  
  // User State
  userFatigue: 'low' | 'moderate' | 'high'
  lastStopTime?: number
  
  // Temporal Context
  timeOfDay: string // "morning" | "afternoon" | "evening" | "night"
  dayOfWeek: string
  isWeekend: boolean
  isPeakHour: boolean
  
  // Route Characteristics
  currentSpeed?: number
  averageSpeed?: number
  upcomingTurns?: number
  upcomingPOIs?: Array<{ type: string; name: string; distance: number }>
  
  // Preferences
  activePreferences: Array<{ rule: string; confidence: number }>
  temporaryPreferences: Array<{ rule: string }>
  persistentPreferences: Array<{ rule: string }>
  
  // Historical Patterns
  preferredStopTypes?: string[] // ["Starbucks", "Shell", "McDonald's"]
  averageTripDuration?: number
  preferredDepartureTime?: string
  
  // ========== ENRICHED DATA (NEW) ==========
  // Rich route information from multiple data sources
  enrichedRouteData?: EnrichedRouteData
  enrichedDataSummary?: string // Formatted for AI consumption
}

/**
 * Build comprehensive context for AI decision-making
 * NOW WITH ENRICHED ROUTE DATA
 */
export async function buildNavigationContext(
  routeEngine: RouteEngine | null,
  additionalData?: Partial<NavigationContext>
): Promise<NavigationContext> {
  const now = new Date()
  const hour = now.getHours()
  const dayOfWeek = now.getDay()
  
  // Temporal context
  const timeOfDay = 
    hour >= 5 && hour < 12 ? 'morning' :
    hour >= 12 && hour < 17 ? 'afternoon' :
    hour >= 17 && hour < 21 ? 'evening' : 'night'
  
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6
  const isPeakHour = 
    (hour >= 7 && hour <= 10) || // Morning rush
    (hour >= 17 && hour <= 20)   // Evening rush
  
  const dayName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dayOfWeek]
  
  // Route context from engine
  let routeContext: Partial<NavigationContext> = {
    isNavigating: false, // Default to false
  }
  let enrichedData: EnrichedRouteData | undefined
  let enrichedSummary: string | undefined
  
  if (routeEngine) {
    const state = routeEngine.getState()
    
    // Check if there's actually an active route
    const hasActiveRoute = !!state.currentRoute
    
    console.log('[contextBuilder] RouteEngine state:', {
      hasCurrentRoute: hasActiveRoute,
      destination: state.destination,
      source: state.source,
      eta: state.currentETA,
      distance: state.currentDistance
    })
    
    routeContext = {
      currentLocation: state.source,
      destination: state.destination,
      destinationName: state.destinationName,
      isNavigating: hasActiveRoute,
      distanceRemaining: state.currentDistance,
      etaMinutes: state.currentETA,
    }
    
    // Only process route data if there's an active route
    if (!hasActiveRoute) {
      console.log('[contextBuilder] No active route - skipping enrichment')
    } else {
      // Calculate progress if we have distance
      if (state.currentDistance && additionalData?.distanceTraveled) {
        const totalDistance = state.currentDistance + additionalData.distanceTraveled
        routeContext.progressPercentage = (additionalData.distanceTraveled / totalDistance) * 100
      }
    
      // ========== ENRICH ROUTE DATA (NEW) ==========
      if (state.currentRoute && state.source && state.destination) {
        try {
        console.log('[contextBuilder] Enriching route with multi-source data...')
        enrichedData = await enrichRouteData(
          state.currentRoute,
          state.source,
          state.destination
        )
        enrichedSummary = formatEnrichedDataForAI(enrichedData)
        console.log('[contextBuilder] Route enrichment complete:', {
          tolls: enrichedData.tollPlazas.length,
          incidents: enrichedData.roadIncidents.length,
          traffic: enrichedData.trafficData.currentLevel,
          weather: enrichedData.weatherConditions.condition,
          pois: enrichedData.nearbyPOIs.length,
        })
        
        // Display all visual enhancements on map
        if (typeof window !== 'undefined') {
          // POI markers disabled - too cluttered
          // Keep POI data for AI context only
          
          // Display toll plaza markers
          if (enrichedData.tollPlazas.length > 0) {
            const displayTolls = (window as any).displayTollMarkers
            if (displayTolls) {
              const tollsForMap = enrichedData.tollPlazas.map(toll => ({
                name: toll.name,
                location: toll.location,
                cost: toll.cost
              }))
              displayTolls(tollsForMap)
              console.log(`[contextBuilder] Displayed ${tollsForMap.length} toll markers`)
            }
          }
          
          // Display speed camera markers
          if (enrichedData.speedCameras.length > 0) {
            const displayCameras = (window as any).displayCameraMarkers
            if (displayCameras) {
              const camerasForMap = enrichedData.speedCameras.map(cam => ({
                location: cam.location,
                speedLimit: cam.speedLimit
              }))
              displayCameras(camerasForMap)
              console.log(`[contextBuilder] Displayed ${camerasForMap.length} camera markers`)
            }
          }
          
          // Air quality overlay disabled by default (too intrusive)
          // Users can enable via legend panel if needed
          // Store AQI data for legend display
          if (enrichedData.airQuality && typeof window !== 'undefined') {
            (window as any).__aqiData = {
              aqi: enrichedData.airQuality.aqi,
              level: enrichedData.airQuality.aqi <= 50 ? 'Good' : 
                     enrichedData.airQuality.aqi <= 100 ? 'Moderate' : 
                     enrichedData.airQuality.aqi <= 150 ? 'Unhealthy for Sensitive' : 'Unhealthy'
            }
            console.log(`[contextBuilder] Air quality: AQI ${enrichedData.airQuality.aqi}`)
          }
          
          // Update route styling based on traffic and road quality
          if (routeEngine) {
            const hasWarnings = enrichedData.roadIncidents.length > 0 || 
                              enrichedData.speedCameras.length > 0 ||
                              (enrichedData.weatherConditions.advisory !== null && 
                               enrichedData.weatherConditions.advisory !== '')
            
            // Map traffic level (handle free_flow)
            const trafficLevel = enrichedData.trafficData.currentLevel === 'free_flow' 
              ? 'light' 
              : enrichedData.trafficData.currentLevel
            
            routeEngine.updateRouteStyle({
              trafficLevel: trafficLevel as 'light' | 'moderate' | 'heavy' | 'severe',
              roadQuality: enrichedData.roadQuality.averageQuality,
              hasWarnings
            })
            
            console.log('[contextBuilder] Route styling updated based on conditions')
          }
        }
      } catch (error) {
        console.error('[contextBuilder] Failed to enrich route:', error)
      }
      }
    }
  }
  
  // Preferences
  const activePrefs = getActivePreferences()
  const tempPrefs = getTemporaryPreferences()
  const persistentPrefs = getPersistentPreferences()
  
  // User fatigue estimation
  const drivingTime = additionalData?.drivingTimeMinutes || 0
  const userFatigue: 'low' | 'moderate' | 'high' = 
    drivingTime < 45 ? 'low' :
    drivingTime < 90 ? 'moderate' : 'high'
  
  // Historical patterns from localStorage
  const preferredStops = getPreferredStops()
  
  return {
    ...routeContext,
    ...additionalData,
    timeOfDay,
    dayOfWeek: dayName,
    isWeekend,
    isPeakHour,
    userFatigue,
    activePreferences: activePrefs.map(p => ({ rule: p.rule, confidence: p.confidence })),
    temporaryPreferences: tempPrefs.map(p => ({ rule: p.rule })),
    persistentPreferences: persistentPrefs.map(p => ({ rule: p.rule })),
    preferredStopTypes: preferredStops,
    enrichedRouteData: enrichedData,
    enrichedDataSummary: enrichedSummary,
  } as NavigationContext
}

/**
 * Format context into natural language for Gemini
 * NOW INCLUDES ENRICHED DATA SUMMARY
 */
export function formatContextForAI(context: NavigationContext): string {
  const parts: string[] = []
  
  // Location & Navigation Status
  if (context.isNavigating && context.destinationName) {
    parts.push(`📍 Currently navigating to ${context.destinationName}`)
    if (context.etaMinutes) {
      parts.push(`⏱️ ETA: ${context.etaMinutes} minutes`)
    }
    if (context.distanceRemaining) {
      parts.push(`📏 Distance remaining: ${(context.distanceRemaining / 1000).toFixed(1)} km`)
    }
  } else {
    parts.push(`📍 No active route - not currently navigating`)
  }
  
  // ========== ENRICHED ROUTE DATA (NEW) ==========
  if (context.enrichedDataSummary) {
    parts.push('')
    parts.push('🗺️ ROUTE INTELLIGENCE:')
    parts.push(context.enrichedDataSummary)
    parts.push('')
  }
  
  // Rest of existing context formatting...
  // Trip Progress
  if (context.drivingTimeMinutes && context.drivingTimeMinutes > 0) {
    parts.push(`🚗 Driving time: ${context.drivingTimeMinutes} minutes`)
    parts.push(`😴 User fatigue level: ${context.userFatigue}`)
  }
  
  if (context.progressPercentage) {
    parts.push(`📊 Trip progress: ${context.progressPercentage.toFixed(0)}%`)
  }
  
  // Temporal Context
  parts.push(`🕐 Time: ${context.timeOfDay} (${context.isPeakHour ? 'peak traffic hours' : 'off-peak'})`)
  parts.push(`📅 Day: ${context.dayOfWeek} ${context.isWeekend ? '(weekend)' : '(weekday)'}`)
  
  // Preferences
  if (context.activePreferences.length > 0) {
    const prefList = context.activePreferences.map(p => 
      `${p.rule} (${(p.confidence * 100).toFixed(0)}% confidence)`
    ).join(', ')
    parts.push(`⚙️ Active preferences: ${prefList}`)
  }
  
  if (context.temporaryPreferences.length > 0) {
    parts.push(`🔄 Temporary (this trip): ${context.temporaryPreferences.map(p => p.rule).join(', ')}`)
  }
  
  // Historical patterns
  if (context.preferredStopTypes && context.preferredStopTypes.length > 0) {
    parts.push(`⭐ User typically prefers: ${context.preferredStopTypes.join(', ')}`)
  }
  
  return parts.join('\n')
}

/**
 * Get preferred stop types from user history
 */
function getPreferredStops(): string[] {
  if (typeof window === 'undefined') return []
  
  try {
    const history = localStorage.getItem('stop_history')
    if (!history) return []
    
    const stops: Array<{ name: string; count: number }> = JSON.parse(history)
    return stops
      .sort((a, b) => b.count - a.count)
      .slice(0, 3)
      .map(s => s.name)
  } catch {
    return []
  }
}

/**
 * Track stop selection for learning preferences
 */
export function trackStopSelection(stopName: string): void {
  if (typeof window === 'undefined') return
  
  try {
    const history = localStorage.getItem('stop_history')
    const stops: Array<{ name: string; count: number }> = history ? JSON.parse(history) : []
    
    const existing = stops.find(s => s.name === stopName)
    if (existing) {
      existing.count++
    } else {
      stops.push({ name: stopName, count: 1 })
    }
    
    localStorage.setItem('stop_history', JSON.stringify(stops))
  } catch (error) {
    console.error('[contextBuilder] Error tracking stop:', error)
  }
}

/**
 * Estimate when user should take a break (proactive suggestion)
 */
export function shouldSuggestBreak(context: NavigationContext): boolean {
  // Suggest break if:
  // 1. Driving > 90 minutes without stop
  // 2. High fatigue
  // 3. Still > 30 minutes from destination
  
  const drivingTime = context.drivingTimeMinutes || 0
  const eta = context.etaMinutes || 0
  
  return (
    drivingTime >= 90 &&
    context.userFatigue === 'high' &&
    eta > 30
  )
}

/**
 * Check if traffic warning is needed
 */
export function shouldWarnTraffic(context: NavigationContext): boolean {
  return context.isPeakHour && !context.isWeekend
}

/**
 * Generate proactive suggestions based on context
 */
export function generateProactiveSuggestions(context: NavigationContext): string[] {
  const suggestions: string[] = []
  
  if (shouldSuggestBreak(context)) {
    suggestions.push('suggest_break')
  }
  
  if (shouldWarnTraffic(context)) {
    suggestions.push('warn_traffic')
  }
  
  // Suggest fuel if approaching low tank (would need sensor data)
  // For now, suggest every 2 hours
  if (context.drivingTimeMinutes && context.drivingTimeMinutes % 120 < 5) {
    suggestions.push('suggest_fuel')
  }
  
  return suggestions
}

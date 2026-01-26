/**
 * Real-time Traffic & Weather Integration
 * Integrate with external APIs for live conditions
 */

import { TrafficInfo, WeatherInfo, IncidentInfo } from '../dataEnrichment'

// ============================================
// GOOGLE MAPS TRAFFIC
// ============================================

/**
 * Get real-time traffic from Google Maps
 */
export async function getGoogleTraffic(
  route: google.maps.DirectionsRoute
): Promise<TrafficInfo> {
  // Google already provides duration_in_traffic
  const normalDuration = route.legs[0].duration?.value || 0
  const trafficDuration = route.legs[0].duration_in_traffic?.value || normalDuration
  const delayMinutes = Math.round((trafficDuration - normalDuration) / 60)
  
  let currentLevel: TrafficInfo['currentLevel'] = 'free_flow'
  if (delayMinutes > 30) currentLevel = 'severe'
  else if (delayMinutes > 15) currentLevel = 'heavy'
  else if (delayMinutes > 5) currentLevel = 'moderate'
  else if (delayMinutes > 0) currentLevel = 'light'
  
  // Predict traffic level based on time of day
  const hour = new Date().getHours()
  let predictedLevel = currentLevel
  
  // Morning rush hour (7-10 AM) or evening rush (5-8 PM)
  const isRushHour = (hour >= 7 && hour <= 10) || (hour >= 17 && hour <= 20)
  if (isRushHour && currentLevel === 'free_flow') {
    predictedLevel = 'moderate'
  }
  
  const avgSpeed = (route.legs[0].distance?.value || 0) / (trafficDuration || 1) * 3.6
  
  return {
    currentLevel,
    predictedLevel,
    avgSpeedKmh: avgSpeed,
    delayMinutes,
    segments: [], // Could parse from Google's traffic layer
  }
}

// ============================================
// OPENWEATHERMAP INTEGRATION
// ============================================

interface OpenWeatherResponse {
  weather: Array<{
    main: string
    description: string
  }>
  main: {
    temp: number
  }
  visibility: number
  wind: {
    speed: number
  }
  rain?: {
    '1h': number
  }
}

/**
 * Get weather from OpenWeatherMap API
 */
export async function getOpenWeatherData(
  location: [number, number]
): Promise<WeatherInfo> {
  const apiKey = process.env.NEXT_PUBLIC_OPENWEATHER_API_KEY
  
  if (!apiKey) {
    console.warn('[Weather] No API key configured')
    return getDefaultWeather()
  }
  
  try {
    const [lng, lat] = location
    const url = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lng}&appid=${apiKey}&units=metric`
    
    const response = await fetch(url)
    if (!response.ok) {
      throw new Error(`Weather API error: ${response.status}`)
    }
    
    const data: OpenWeatherResponse = await response.json()
    
    const condition = mapWeatherCondition(data.weather[0]?.main || 'Clear')
    const temperature = data.main.temp
    const visibility = data.visibility
    const windSpeed = data.wind.speed * 3.6 // m/s to km/h
    const precipitation = data.rain?.['1h'] || 0
    
    // Generate advisory
    let advisory: string | null = null
    if (condition === 'rain' && precipitation > 5) {
      advisory = 'heavy_rain_warning'
    } else if (condition === 'fog' && visibility < 1000) {
      advisory = 'low_visibility_warning'
    } else if (condition === 'storm') {
      advisory = 'severe_weather_warning'
    }
    
    return {
      condition,
      temperature,
      visibility,
      precipitation,
      windSpeed,
      advisory,
    }
  } catch (error) {
    console.error('[Weather] Failed to fetch:', error)
    return getDefaultWeather()
  }
}

function mapWeatherCondition(owmCondition: string): WeatherInfo['condition'] {
  const mapping: Record<string, WeatherInfo['condition']> = {
    'Clear': 'clear',
    'Clouds': 'clear', // Treat clouds as clear
    'Rain': 'rain',
    'Drizzle': 'rain',
    'Thunderstorm': 'storm',
    'Snow': 'rain', // Treat snow as rain
    'Mist': 'fog',
    'Fog': 'fog',
    'Haze': 'fog',
  }
  return mapping[owmCondition] || 'clear'
}

function getDefaultWeather(): WeatherInfo {
  return {
    condition: 'clear',
    temperature: 25,
    visibility: 10000,
    precipitation: 0,
    windSpeed: 0,
    advisory: null,
  }
}

// ============================================
// TOMTOM TRAFFIC API (Alternative)
// ============================================

/**
 * Get traffic incidents from TomTom
 * Provides detailed incident data (accidents, construction, closures)
 */
export async function getTomTomIncidents(
  bbox: { minLat: number; maxLat: number; minLng: number; maxLng: number }
): Promise<IncidentInfo[]> {
  const apiKey = process.env.NEXT_PUBLIC_TOMTOM_API_KEY
  
  if (!apiKey) {
    console.warn('[TomTom] No API key configured')
    return []
  }
  
  try {
    const url = `https://api.tomtom.com/traffic/services/5/incidentDetails?key=${apiKey}&bbox=${bbox.minLng},${bbox.minLat},${bbox.maxLng},${bbox.maxLat}&fields={incidents{type,geometry{type,coordinates},properties{id,iconCategory,magnitudeOfDelay,events{description,code},startTime}}}`
    
    const response = await fetch(url)
    if (!response.ok) {
      throw new Error(`TomTom API error: ${response.status}`)
    }
    
    const data = await response.json()
    
    const incidents: IncidentInfo[] = []
    
    data.incidents?.forEach((incident: any) => {
      const coords = incident.geometry?.coordinates?.[0]
      if (!coords) return
      
      const type = mapTomTomIncidentType(incident.properties?.iconCategory)
      const description = incident.properties?.events?.[0]?.description || 'Incident'
      const severity = mapTomTomSeverity(incident.properties?.magnitudeOfDelay)
      
      incidents.push({
        type,
        location: [coords[0], coords[1]],
        description,
        severity,
        reportedAt: new Date(incident.properties?.startTime).getTime(),
        source: 'tomtom',
      })
    })
    
    return incidents
  } catch (error) {
    console.error('[TomTom] Failed to fetch incidents:', error)
    return []
  }
}

function mapTomTomIncidentType(iconCategory: number): IncidentInfo['type'] {
  // TomTom icon categories
  if (iconCategory >= 0 && iconCategory <= 3) return 'accident'
  if (iconCategory >= 4 && iconCategory <= 6) return 'construction'
  if (iconCategory === 7) return 'road_closure'
  if (iconCategory >= 8 && iconCategory <= 10) return 'hazard'
  return 'hazard'
}

function mapTomTomSeverity(magnitude: number): IncidentInfo['severity'] {
  if (magnitude >= 4) return 'high'
  if (magnitude >= 2) return 'medium'
  return 'low'
}

// ============================================
// GOOGLE PLACES API (POI DATA)
// ============================================

/**
 * Get detailed POI information from Google Places
 */
export async function getGooglePlaceDetails(
  placeId: string
): Promise<{
  rating: number
  priceLevel: number
  openNow: boolean
  reviews: number
  amenities: string[]
} | null> {
  // This would use Google Places Details API
  // Requires API key and proper setup
  
  try {
    // In production: Call Places Details API
    // const service = new google.maps.places.PlacesService(map)
    // service.getDetails({ placeId }, callback)
    
    return null
  } catch (error) {
    console.error('[Places] Failed to fetch details:', error)
    return null
  }
}

/**
 * Search for POIs near a location
 */
export async function searchGooglePlacesNearby(
  location: [number, number],
  type: string,
  radius: number = 5000
): Promise<Array<{
  placeId: string
  name: string
  location: [number, number]
  rating: number
  openNow: boolean
}>> {
  // This would use Google Places Nearby Search API
  // Returns POIs like restaurants, fuel stations, etc.
  
  try {
    // In production: Call Places Nearby Search
    // const service = new google.maps.places.PlacesService(map)
    // service.nearbySearch({ location, radius, type }, callback)
    
    return []
  } catch (error) {
    console.error('[Places] Failed to search:', error)
    return []
  }
}

// ============================================
// CACHE LAYER
// ============================================

interface CachedData<T> {
  data: T
  timestamp: number
  expiresIn: number // milliseconds
}

const cache = new Map<string, CachedData<any>>()

/**
 * Get cached data or fetch fresh
 */
export async function getCached<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttl: number = 300000 // 5 minutes default
): Promise<T> {
  const cached = cache.get(key)
  
  if (cached && Date.now() - cached.timestamp < cached.expiresIn) {
    console.log(`[Cache] Hit for ${key}`)
    return cached.data
  }
  
  console.log(`[Cache] Miss for ${key}, fetching...`)
  const data = await fetcher()
  
  cache.set(key, {
    data,
    timestamp: Date.now(),
    expiresIn: ttl,
  })
  
  return data
}

/**
 * Clear cache (useful for debugging)
 */
export function clearCache(): void {
  cache.clear()
  console.log('[Cache] Cleared')
}

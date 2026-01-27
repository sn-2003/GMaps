/**
 * Google Enhanced APIs Integration
 * Leverage Google's own APIs for superior data quality
 * 
 * These APIs are already enabled in your Google Cloud Console:
 * - Weather API (better than OpenWeatherMap)
 * - Air Quality API (health considerations)
 * - Pollen API (allergy warnings)
 * - Routes API (optimized routing)
 * - Places API (New) (200M+ places with rich data)
 */

import { WeatherInfo, EnrichedPOI } from '../dataEnrichment'

const GOOGLE_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY

// ============================================
// GOOGLE WEATHER API
// ============================================

interface GoogleWeatherResponse {
  current?: {
    values: {
      temperature: number
      weatherCode: number
      visibility: number
      precipitationIntensity: number
      windSpeed: number
      humidity: number
      cloudCover: number
    }
  }
  hourly?: Array<{
    time: string
    values: {
      temperature: number
      weatherCode: number
      precipitationProbability: number
    }
  }>
}

/**
 * Get weather data from Google Weather API
 * Superior to OpenWeatherMap - uses Google's own data
 */
export async function getGoogleWeather(
  location: [number, number]
): Promise<WeatherInfo> {
  if (!GOOGLE_API_KEY) {
    console.warn('[Google Weather] No API key configured')
    return getDefaultWeather()
  }
  
  try {
    const [lng, lat] = location
    const url = `https://weather.googleapis.com/v1/weather?location=${lat},${lng}&key=${GOOGLE_API_KEY}`
    
    const response = await fetch(url)
    if (!response.ok) {
      console.warn(`[Google Weather] API returned ${response.status}, using defaults`)
      return getDefaultWeather()
    }
    
    const data: GoogleWeatherResponse = await response.json()
    
    if (!data.current) {
      return getDefaultWeather()
    }
    
    const values = data.current.values
    const condition = mapWeatherCode(values.weatherCode)
    
    // Generate advisory based on conditions
    let advisory: string | null = null
    if (values.precipitationIntensity > 5) {
      advisory = 'heavy_rain_warning'
    } else if (values.visibility < 1000) {
      advisory = 'low_visibility_warning'
    } else if (values.weatherCode >= 80 && values.weatherCode <= 99) {
      advisory = 'severe_weather_warning'
    }
    
    return {
      condition,
      temperature: values.temperature,
      visibility: values.visibility,
      precipitation: values.precipitationIntensity,
      windSpeed: values.windSpeed,
      advisory,
    }
  } catch (error) {
    console.error('[Google Weather] Failed to fetch:', error)
    return getDefaultWeather()
  }
}

function mapWeatherCode(code: number): WeatherInfo['condition'] {
  // WMO Weather codes
  if (code === 0) return 'clear'
  if (code >= 1 && code <= 3) return 'clear' // Partly cloudy
  if (code >= 45 && code <= 48) return 'fog'
  if (code >= 51 && code <= 67) return 'rain'
  if (code >= 71 && code <= 77) return 'rain' // Snow as rain
  if (code >= 80 && code <= 99) return 'storm'
  return 'clear'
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
// AIR QUALITY API
// ============================================

export interface AirQualityInfo {
  aqi: number // Air Quality Index (0-500)
  category: 'good' | 'moderate' | 'unhealthy_sensitive' | 'unhealthy' | 'very_unhealthy' | 'hazardous'
  dominantPollutant: string // 'pm25', 'pm10', 'o3', 'no2', 'so2', 'co'
  healthRecommendation: string
  pollutants: {
    pm25?: number
    pm10?: number
    o3?: number
    no2?: number
    so2?: number
    co?: number
  }
}

/**
 * Get air quality data from Google Air Quality API
 * Resolution: 500x500 meters
 */
export async function getAirQuality(
  location: [number, number]
): Promise<AirQualityInfo | null> {
  if (!GOOGLE_API_KEY) {
    console.warn('[Air Quality] No API key configured')
    return null
  }
  
  try {
    const [lng, lat] = location
    const url = `https://airquality.googleapis.com/v1/currentConditions:lookup?key=${GOOGLE_API_KEY}`
    
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        location: { latitude: lat, longitude: lng },
      }),
    })
    
    if (!response.ok) {
      throw new Error(`Air Quality API error: ${response.status}`)
    }
    
    const data = await response.json()
    
    const aqi = data.indexes?.[0]?.aqi || 50
    const category = getAQICategory(aqi)
    const dominantPollutant = data.indexes?.[0]?.dominantPollutant || 'pm25'
    
    return {
      aqi,
      category,
      dominantPollutant,
      healthRecommendation: getHealthRecommendation(category),
      pollutants: {
        pm25: data.pollutants?.pm25?.concentration?.value,
        pm10: data.pollutants?.pm10?.concentration?.value,
        o3: data.pollutants?.o3?.concentration?.value,
        no2: data.pollutants?.no2?.concentration?.value,
        so2: data.pollutants?.so2?.concentration?.value,
        co: data.pollutants?.co?.concentration?.value,
      },
    }
  } catch (error) {
    console.error('[Air Quality] Failed to fetch:', error)
    return null
  }
}

function getAQICategory(aqi: number): AirQualityInfo['category'] {
  if (aqi <= 50) return 'good'
  if (aqi <= 100) return 'moderate'
  if (aqi <= 150) return 'unhealthy_sensitive'
  if (aqi <= 200) return 'unhealthy'
  if (aqi <= 300) return 'very_unhealthy'
  return 'hazardous'
}

function getHealthRecommendation(category: AirQualityInfo['category']): string {
  const recommendations = {
    good: 'Air quality is satisfactory',
    moderate: 'Acceptable for most people',
    unhealthy_sensitive: 'Sensitive groups should limit prolonged outdoor exertion',
    unhealthy: 'Everyone should limit prolonged outdoor exertion',
    very_unhealthy: 'Avoid outdoor activities',
    hazardous: 'Stay indoors and keep windows closed',
  }
  return recommendations[category]
}

// ============================================
// POLLEN API
// ============================================

export interface PollenInfo {
  overallIndex: number // 0-5
  overallRisk: 'low' | 'moderate' | 'high' | 'very_high'
  tree: { index: number; risk: string }
  grass: { index: number; risk: string }
  weed: { index: number; risk: string }
  healthRecommendation: string
}

/**
 * Get pollen data from Google Pollen API
 * Resolution: 1x1 km
 */
export async function getPollenData(
  location: [number, number]
): Promise<PollenInfo | null> {
  if (!GOOGLE_API_KEY) {
    console.warn('[Pollen] No API key configured')
    return null
  }
  
  try {
    const [lng, lat] = location
    const url = `https://pollen.googleapis.com/v1/forecast:lookup?key=${GOOGLE_API_KEY}&location.latitude=${lat}&location.longitude=${lng}&days=1`
    
    const response = await fetch(url)
    if (!response.ok) {
      console.warn(`[Pollen] API not available (${response.status}) - may not be supported in this region`)
      return null
    }
    
    const data = await response.json()
    
    const dailyInfo = data.dailyInfo?.[0]
    if (!dailyInfo) return null
    
    const plantInfo = dailyInfo.plantInfo || []
    const tree = plantInfo.find((p: any) => p.plantType === 'TREE')
    const grass = plantInfo.find((p: any) => p.plantType === 'GRASS')
    const weed = plantInfo.find((p: any) => p.plantType === 'WEED')
    
    const maxIndex = Math.max(
      tree?.indexInfo?.value || 0,
      grass?.indexInfo?.value || 0,
      weed?.indexInfo?.value || 0
    )
    
    const overallRisk = getPollenRisk(maxIndex)
    
    return {
      overallIndex: maxIndex,
      overallRisk,
      tree: {
        index: tree?.indexInfo?.value || 0,
        risk: getPollenRisk(tree?.indexInfo?.value || 0),
      },
      grass: {
        index: grass?.indexInfo?.value || 0,
        risk: getPollenRisk(grass?.indexInfo?.value || 0),
      },
      weed: {
        index: weed?.indexInfo?.value || 0,
        risk: getPollenRisk(weed?.indexInfo?.value || 0),
      },
      healthRecommendation: getPollenRecommendation(overallRisk),
    }
  } catch (error) {
    console.error('[Pollen] Failed to fetch:', error)
    return null
  }
}

function getPollenRisk(index: number): PollenInfo['overallRisk'] {
  if (index <= 1) return 'low'
  if (index <= 3) return 'moderate'
  if (index <= 4) return 'high'
  return 'very_high'
}

function getPollenRecommendation(risk: PollenInfo['overallRisk']): string {
  const recommendations = {
    low: 'No precautions needed',
    moderate: 'Consider taking allergy medication if sensitive',
    high: 'Take allergy medication, limit outdoor activities',
    very_high: 'Stay indoors if possible, keep windows closed',
  }
  return recommendations[risk]
}

// ============================================
// PLACES API (NEW)
// ============================================

/**
 * Search places using Google's new Places API
 * Access to 200M+ places with rich data
 */
export async function searchPlacesNew(
  location: [number, number],
  query: string,
  radius: number = 5000
): Promise<EnrichedPOI[]> {
  if (!GOOGLE_API_KEY) {
    console.warn('[Places New] No API key configured')
    return []
  }
  
  try {
    const [lng, lat] = location
    const url = `https://places.googleapis.com/v1/places:searchNearby`
    
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': GOOGLE_API_KEY,
        'X-Goog-FieldMask': 'places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.priceLevel,places.currentOpeningHours,places.primaryType',
      },
      body: JSON.stringify({
        locationRestriction: {
          circle: {
            center: { latitude: lat, longitude: lng },
            radius,
          },
        },
        includedTypes: [query],
        maxResultCount: 20,
      }),
    })
    
    if (!response.ok) {
      throw new Error(`Places New API error: ${response.status}`)
    }
    
    const data = await response.json()
    
    const pois: EnrichedPOI[] = []
    
    data.places?.forEach((place: any) => {
      const placeLng = place.location?.longitude
      const placeLat = place.location?.latitude
      
      if (!placeLng || !placeLat) return
      
      const distance = calculateDistance(
        [lng, lat],
        [placeLng, placeLat]
      )
      
      pois.push({
        name: place.displayName?.text || 'Unknown',
        location: [placeLng, placeLat],
        type: place.primaryType || query,
        distanceFromRoute: distance,
        rating: place.rating || 0,
        priceLevel: place.priceLevel || 1,
        openNow: place.currentOpeningHours?.openNow || false,
        amenities: [],
        reviews: place.userRatingCount || 0,
        waitTime: null,
      })
    })
    
    return pois
  } catch (error) {
    console.error('[Places New] Failed to search:', error)
    return []
  }
}

function calculateDistance(
  coord1: [number, number],
  coord2: [number, number]
): number {
  const R = 6371000 // Earth radius in meters
  const lat1 = coord1[1] * Math.PI / 180
  const lat2 = coord2[1] * Math.PI / 180
  const deltaLat = (coord2[1] - coord1[1]) * Math.PI / 180
  const deltaLng = (coord2[0] - coord1[0]) * Math.PI / 180
  
  const a = Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) *
    Math.sin(deltaLng / 2) * Math.sin(deltaLng / 2)
  
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  
  return R * c
}

// ============================================
// ROUTES API (Performance Optimized)
// ============================================

/**
 * Get optimized route using Routes API
 * Performance improvement over standard Directions API
 */
export async function getOptimizedRoute(
  origin: [number, number],
  destination: [number, number],
  waypoints?: [number, number][]
): Promise<any> {
  if (!GOOGLE_API_KEY) {
    console.warn('[Routes API] No API key configured')
    return null
  }
  
  try {
    const url = `https://routes.googleapis.com/directions/v2:computeRoutes`
    
    const body: any = {
      origin: {
        location: {
          latLng: {
            latitude: origin[1],
            longitude: origin[0],
          },
        },
      },
      destination: {
        location: {
          latLng: {
            latitude: destination[1],
            longitude: destination[0],
          },
        },
      },
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE',
      computeAlternativeRoutes: true,
      routeModifiers: {
        avoidTolls: false,
        avoidHighways: false,
        avoidFerries: true,
      },
    }
    
    if (waypoints && waypoints.length > 0) {
      body.intermediates = waypoints.map(wp => ({
        location: {
          latLng: {
            latitude: wp[1],
            longitude: wp[0],
          },
        },
      }))
    }
    
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': GOOGLE_API_KEY,
        'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.polyline,routes.legs,routes.travelAdvisory',
      },
      body: JSON.stringify(body),
    })
    
    if (!response.ok) {
      throw new Error(`Routes API error: ${response.status}`)
    }
    
    const data = await response.json()
    return data
  } catch (error) {
    console.error('[Routes API] Failed to fetch:', error)
    return null
  }
}

// ============================================
// FORMAT FOR AI
// ============================================

/**
 * Format Google-specific data for AI consumption
 */
export function formatGoogleDataForAI(
  airQuality: AirQualityInfo | null,
  pollen: PollenInfo | null
): string {
  const parts: string[] = []
  
  if (airQuality) {
    const emoji = airQuality.category === 'good' ? '🟢' : 
                  airQuality.category === 'moderate' ? '🟡' : 
                  airQuality.category === 'unhealthy_sensitive' ? '🟠' : '🔴'
    
    parts.push(`${emoji} Air Quality: ${airQuality.category.replace('_', ' ')} (AQI ${airQuality.aqi})`)
    
    if (airQuality.category !== 'good') {
      parts.push(`   ⚠️ ${airQuality.healthRecommendation}`)
    }
  }
  
  if (pollen) {
    if (pollen.overallRisk !== 'low') {
      const emoji = pollen.overallRisk === 'moderate' ? '🟡' : 
                    pollen.overallRisk === 'high' ? '🟠' : '🔴'
      
      parts.push(`${emoji} Pollen: ${pollen.overallRisk.replace('_', ' ')} (Index ${pollen.overallIndex})`)
      parts.push(`   🌳 Tree: ${pollen.tree.risk}, 🌾 Grass: ${pollen.grass.risk}, 🌿 Weed: ${pollen.weed.risk}`)
      parts.push(`   💊 ${pollen.healthRecommendation}`)
    }
  }
  
  return parts.join('\n')
}

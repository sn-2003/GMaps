/**
 * Data Enrichment Layer
 * Aggregates data from multiple sources to provide rich context for AI decisions
 * 
 * Data Sources:
 * 1. Google Maps APIs (Places, Roads, Traffic, Weather, Air Quality, Pollen)
 * 2. OpenStreetMap (road metadata, POIs)
 * 3. Static datasets (tolls, speed cameras, road quality)
 * 4. Real-time APIs (weather, traffic incidents)
 */

import { tollPlazaData, speedCameraData, fuelStationData } from './datasets/staticData'
import { 
  getNHAITollsAlongRoute,
  calculateTotalTollCost,
  getFASTagSavings,
  formatTollDataForAI
} from './integrations/nhaiTollSystem'
import { 
  getGoogleWeather, 
  getAirQuality, 
  getPollenData, 
  searchPlacesNew,
  formatGoogleDataForAI,
  type AirQualityInfo,
  type PollenInfo
} from './integrations/googleEnhancedAPIs'

// ============================================
// TYPES & INTERFACES
// ============================================

export interface EnrichedRouteData {
  // Basic route info
  distance: number // meters
  duration: number // seconds
  polyline: string
  
  // Road characteristics
  roadTypes: RoadTypeBreakdown
  roadQuality: RoadQualityInfo
  elevationProfile: ElevationPoint[]
  
  // Traffic & conditions
  trafficData: TrafficInfo
  weatherConditions: WeatherInfo
  roadIncidents: IncidentInfo[]
  
  // Cost factors
  tollPlazas: TollPlazaInfo[]
  estimatedFuelCost: number
  parkingInfo: ParkingInfo | null
  
  // Safety & regulations
  speedLimits: SpeedLimitSegment[]
  speedCameras: SpeedCameraLocation[]
  dangerousSegments: DangerousSegment[]
  
  // POIs along route
  nearbyPOIs: EnrichedPOI[]
  
  // ========== GOOGLE ENHANCED DATA (NEW) ==========
  // Health & Environment (from Google APIs)
  airQuality?: AirQualityInfo
  pollenInfo?: PollenInfo
  
  // Metadata
  dataConfidence: number // 0-1, how complete is this data
  lastUpdated: number
}

export interface RoadTypeBreakdown {
  highway: number // percentage
  national_highway: number
  state_highway: number
  urban: number
  rural: number
  service_road: number
}

export interface RoadQualityInfo {
  averageQuality: number // 0-10 scale
  segments: Array<{
    start: [number, number]
    end: [number, number]
    quality: number
    issues: string[] // ['potholes', 'narrow', 'unpaved']
  }>
}

export interface ElevationPoint {
  location: [number, number]
  elevation: number // meters
  distanceFromStart: number // meters
}

export interface TrafficInfo {
  currentLevel: 'free_flow' | 'light' | 'moderate' | 'heavy' | 'severe'
  predictedLevel: 'free_flow' | 'light' | 'moderate' | 'heavy' | 'severe'
  avgSpeedKmh: number
  delayMinutes: number
  segments: Array<{
    start: [number, number]
    end: [number, number]
    level: string
    speedKmh: number
  }>
}

export interface WeatherInfo {
  condition: string // 'clear', 'rain', 'fog', 'storm'
  temperature: number // celsius
  visibility: number // meters
  precipitation: number // mm/hour
  windSpeed: number // km/h
  advisory: string | null // 'drive_carefully', 'heavy_rain_warning'
}

export interface IncidentInfo {
  type: 'accident' | 'construction' | 'road_closure' | 'hazard' | 'police'
  location: [number, number]
  description: string
  severity: 'low' | 'medium' | 'high'
  reportedAt: number
  source: string // 'google', 'waze', 'user_report'
}

export interface TollPlazaInfo {
  name: string
  location: [number, number]
  cost: number // INR
  vehicleType: string // 'car', 'truck', 'motorcycle'
  paymentMethods: string[] // ['fastag', 'cash', 'card']
  estimatedWaitTime: number // minutes
}

export interface ParkingInfo {
  available: boolean
  costPerHour: number // INR
  totalSpots: number
  occupancy: number // percentage
  type: 'street' | 'lot' | 'garage'
}

export interface SpeedLimitSegment {
  start: [number, number]
  end: [number, number]
  speedLimit: number // km/h
  enforced: boolean
}

export interface SpeedCameraLocation {
  location: [number, number]
  speedLimit: number
  type: 'fixed' | 'mobile'
  direction: string
}

export interface DangerousSegment {
  start: [number, number]
  end: [number, number]
  reason: string // 'sharp_curve', 'steep_descent', 'accident_prone'
  severity: number // 0-10
}

export interface EnrichedPOI {
  name: string
  location: [number, number]
  type: string // 'restaurant', 'fuel_station', 'hotel'
  distanceFromRoute: number // meters
  rating: number // 0-5
  priceLevel: number // 1-4
  openNow: boolean
  amenities: string[] // ['wifi', 'parking', 'restroom']
  reviews: number
  waitTime: number | null // minutes
}

// ============================================
// DATA ENRICHMENT FUNCTIONS
// ============================================

/**
 * Main function: Enrich route with all available data
 * NOW INCLUDES GOOGLE ENHANCED APIS (Weather, Air Quality, Pollen)
 */
export async function enrichRouteData(
  route: google.maps.DirectionsRoute,
  source: [number, number],
  destination: [number, number]
): Promise<EnrichedRouteData> {
  console.log('[dataEnrichment] Enriching route with multiple data sources (including Google APIs)...')
  
  const startTime = Date.now()
  
  // Parallel data fetching for speed
  const [
    roadTypes,
    roadQuality,
    trafficData,
    weatherData,
    incidents,
    tollData,
    speedData,
    poisData,
    airQuality,
    pollenInfo,
  ] = await Promise.all([
    analyzeRoadTypes(route),
    getRoadQuality(route),
    getTrafficData(route),
    getGoogleWeather(destination), // Use Google Weather instead of OpenWeatherMap
    getRoadIncidents(route),
    getTollPlazasOnRoute(route),
    getSpeedLimitData(route),
    getNearbyPOIs(route, destination),
    getAirQuality(destination), // Google Air Quality API
    getPollenData(destination), // Google Pollen API
  ])
  
  const enrichedData: EnrichedRouteData = {
    distance: route.legs[0].distance?.value || 0,
    duration: route.legs[0].duration?.value || 0,
    polyline: route.overview_polyline || '',
    roadTypes,
    roadQuality,
    elevationProfile: [], // Would need elevation API
    trafficData,
    weatherConditions: weatherData,
    roadIncidents: incidents,
    tollPlazas: tollData.plazas,
    estimatedFuelCost: calculateFuelCost(route.legs[0].distance?.value || 0),
    parkingInfo: await getParkingInfo(destination),
    speedLimits: speedData.segments,
    speedCameras: speedData.cameras,
    dangerousSegments: identifyDangerousSegments(route),
    nearbyPOIs: poisData,
    airQuality: airQuality || undefined,
    pollenInfo: pollenInfo || undefined,
    dataConfidence: 0.85, // Based on data completeness
    lastUpdated: Date.now(),
  }
  
  console.log(`[dataEnrichment] Enrichment complete in ${Date.now() - startTime}ms`)
  return enrichedData
}

/**
 * Analyze road types from route geometry
 */
async function analyzeRoadTypes(route: google.maps.DirectionsRoute): Promise<RoadTypeBreakdown> {
  // Use OpenStreetMap data or Google Roads API
  // For now, estimate from route hints
  const totalDistance = route.legs[0].distance?.value || 1
  
  // Analyze from steps
  let highwayDistance = 0
  let urbanDistance = 0
  
  route.legs[0].steps?.forEach(step => {
    const instruction = step.instructions?.toLowerCase() || ''
    const distance = step.distance?.value || 0
    
    if (instruction.includes('highway') || instruction.includes('expressway')) {
      highwayDistance += distance
    } else if (instruction.includes('road') || instruction.includes('street')) {
      urbanDistance += distance
    }
  })
  
  return {
    highway: (highwayDistance / totalDistance) * 100,
    national_highway: 0,
    state_highway: 0,
    urban: (urbanDistance / totalDistance) * 100,
    rural: 0,
    service_road: 0,
  }
}

/**
 * Get road quality information from datasets
 */
async function getRoadQuality(route: google.maps.DirectionsRoute): Promise<RoadQualityInfo> {
  // In production: Query road quality database
  // For now: Estimate based on road type
  
  return {
    averageQuality: 7.5,
    segments: [],
  }
}

/**
 * Get real-time traffic data
 */
async function getTrafficData(route: google.maps.DirectionsRoute): Promise<TrafficInfo> {
  // Use Google Maps Traffic Layer or TomTom Traffic API
  // For now: Use duration_in_traffic from Google
  
  const normalDuration = route.legs[0].duration?.value || 0
  const trafficDuration = route.legs[0].duration_in_traffic?.value || normalDuration
  const delayMinutes = Math.round((trafficDuration - normalDuration) / 60)
  
  let currentLevel: TrafficInfo['currentLevel'] = 'free_flow'
  if (delayMinutes > 30) currentLevel = 'severe'
  else if (delayMinutes > 15) currentLevel = 'heavy'
  else if (delayMinutes > 5) currentLevel = 'moderate'
  else if (delayMinutes > 0) currentLevel = 'light'
  
  const avgSpeed = (route.legs[0].distance?.value || 0) / (trafficDuration || 1) * 3.6
  
  return {
    currentLevel,
    predictedLevel: currentLevel,
    avgSpeedKmh: avgSpeed,
    delayMinutes,
    segments: [],
  }
}

/**
 * Get weather conditions at destination
 */
async function getWeatherConditions(destination: [number, number]): Promise<WeatherInfo> {
  // In production: Call OpenWeatherMap API or IMD API
  // For now: Return default
  
  try {
    // You can integrate OpenWeatherMap here
    // const apiKey = process.env.OPENWEATHER_API_KEY
    // const url = `https://api.openweathermap.org/data/2.5/weather?lat=${destination[1]}&lon=${destination[0]}&appid=${apiKey}`
    
    return {
      condition: 'clear',
      temperature: 28,
      visibility: 10000,
      precipitation: 0,
      windSpeed: 10,
      advisory: null,
    }
  } catch (error) {
    console.error('[dataEnrichment] Weather fetch error:', error)
    return {
      condition: 'unknown',
      temperature: 25,
      visibility: 10000,
      precipitation: 0,
      windSpeed: 0,
      advisory: null,
    }
  }
}

/**
 * Get road incidents (accidents, construction, etc.)
 */
async function getRoadIncidents(route: google.maps.DirectionsRoute): Promise<IncidentInfo[]> {
  // In production: Integrate with Waze API, Google Traffic Incidents, or HERE Maps
  // For now: Return empty
  
  return []
}

/**
 * Get toll plazas on route
 */
async function getTollPlazasOnRoute(route: google.maps.DirectionsRoute): Promise<{
  plazas: TollPlazaInfo[]
  totalCost: number
}> {
  try {
    // Use NHAI real-time toll data
    console.log('[dataEnrichment] Fetching real-time NHAI toll data...')
    const nhaiTolls = await getNHAITollsAlongRoute(route, 5) // 5km corridor
    
    const tollCalculation = await calculateTotalTollCost(route, 'car', false)
    
    console.log(`[dataEnrichment] NHAI found ${nhaiTolls.length} toll plazas (₹${tollCalculation.totalCost} total)`)
    
    return {
      plazas: nhaiTolls,
      totalCost: tollCalculation.totalCost,
    }
  } catch (error) {
    console.error('[dataEnrichment] NHAI API failed, using fallback:', error)
    
    // Fallback to static data
    const plazas: TollPlazaInfo[] = []
    let totalCost = 0
    
    const routePath = route.overview_path || []
    
    tollPlazaData.forEach(plaza => {
      const isOnRoute = routePath.some(point => {
        const distance = getDistance(
          [point.lng(), point.lat()],
          plaza.location
        )
        return distance < 1000 // Within 1km of route
      })
      
      if (isOnRoute) {
        plazas.push(plaza)
        totalCost += plaza.cost
      }
    })
    
    return { plazas, totalCost }
  }
}

/**
 * Get speed limit and camera data
 */
async function getSpeedLimitData(route: google.maps.DirectionsRoute): Promise<{
  segments: SpeedLimitSegment[]
  cameras: SpeedCameraLocation[]
}> {
  // Check route against speed camera database
  const cameras: SpeedCameraLocation[] = []
  const routePath = route.overview_path || []
  
  speedCameraData.forEach(camera => {
    const isNearRoute = routePath.some(point => {
      const distance = getDistance(
        [point.lng(), point.lat()],
        camera.location
      )
      return distance < 500 // Within 500m
    })
    
    if (isNearRoute) {
      cameras.push(camera)
    }
  })
  
  return {
    segments: [], // Would need speed limit database
    cameras,
  }
}

/**
 * Get POIs near route and destination
 * NOW USES GOOGLE PLACES API (NEW)
 */
async function getNearbyPOIs(
  route: google.maps.DirectionsRoute,
  destination: [number, number]
): Promise<EnrichedPOI[]> {
  try {
    // Search for common POI types along the route
    const routePath = route.overview_path || []
    const midIndex = Math.floor(routePath.length / 2)
    const midPoint = routePath[midIndex]
    
    if (!midPoint) return []
    
    const searchCenter: [number, number] = [midPoint.lng(), midPoint.lat()]
    
    // Parallel search for different POI types
    const [restaurants, fuel, hotels] = await Promise.all([
      searchPlacesNew(searchCenter, 'restaurant', 10000),
      searchPlacesNew(searchCenter, 'gas_station', 10000),
      searchPlacesNew(searchCenter, 'hotel', 10000),
    ])
    
    // Combine and sort by rating
    const allPOIs = [...restaurants, ...fuel, ...hotels]
      .sort((a, b) => b.rating - a.rating)
      .slice(0, 20) // Top 20 POIs
    
    console.log(`[dataEnrichment] Found ${allPOIs.length} POIs:`, {
      restaurants: restaurants.length,
      fuel: fuel.length,
      hotels: hotels.length,
    })
    
    return allPOIs
  } catch (error) {
    console.error('[dataEnrichment] Failed to get POIs:', error)
    return []
  }
}

/**
 * Get parking info at destination
 */
async function getParkingInfo(destination: [number, number]): Promise<ParkingInfo | null> {
  // In production: Call parking availability API
  // For now: Return null
  
  return null
}

/**
 * Identify dangerous road segments
 */
function identifyDangerousSegments(route: google.maps.DirectionsRoute): DangerousSegment[] {
  // Analyze route for sharp curves, steep grades, accident-prone areas
  // For now: Return empty
  
  return []
}

/**
 * Calculate estimated fuel cost
 */
function calculateFuelCost(distanceMeters: number): number {
  const distanceKm = distanceMeters / 1000
  const avgMileage = 15 // km per liter
  const fuelPricePerLiter = 105 // INR (current average petrol price in India)
  
  return (distanceKm / avgMileage) * fuelPricePerLiter
}

/**
 * Calculate distance between two coordinates (Haversine)
 */
function getDistance(coord1: [number, number], coord2: [number, number]): number {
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
// DATA FORMATTING FOR AI
// ============================================

/**
 * Format enriched data for Gemini context
 */
export function formatEnrichedDataForAI(data: EnrichedRouteData): string {
  const parts: string[] = []
  
  // Route overview
  parts.push(`📏 Route: ${(data.distance / 1000).toFixed(1)} km, ${Math.round(data.duration / 60)} min`)
  
  // Traffic conditions
  if (data.trafficData.delayMinutes > 0) {
    parts.push(`🚦 Traffic: ${data.trafficData.currentLevel} (${data.trafficData.delayMinutes} min delay)`)
    parts.push(`   Average speed: ${data.trafficData.avgSpeedKmh.toFixed(0)} km/h`)
  }
  
  // Weather
  if (data.weatherConditions.condition !== 'clear') {
    parts.push(`🌦️ Weather: ${data.weatherConditions.condition}, ${data.weatherConditions.temperature}°C`)
    if (data.weatherConditions.advisory) {
      parts.push(`   ⚠️ ${data.weatherConditions.advisory}`)
    }
  }
  
  // Tolls - Make this prominent and detailed
  if (data.tollPlazas.length > 0) {
    const totalCost = data.tollPlazas.reduce((sum, p) => sum + p.cost, 0)
    const totalWaitTime = data.tollPlazas.reduce((sum, p) => sum + p.estimatedWaitTime, 0)
    
    parts.push(`\n💰 TOLL INFORMATION:`)
    parts.push(`   Total Plazas: ${data.tollPlazas.length}`)
    parts.push(`   Total Cost: ₹${totalCost}`)
    parts.push(`   Estimated Wait Time: ${totalWaitTime} minutes`)
    parts.push(`\n   Toll Plazas on Route:`)
    
    data.tollPlazas.forEach((plaza, idx) => {
      const hasFASTag = plaza.paymentMethods.includes('fastag')
      parts.push(`   ${idx + 1}. ${plaza.name}: ₹${plaza.cost}${hasFASTag ? ' ✓ FASTag' : ''}`)
    })
    
    // FASTag recommendation
    const fastagSavings = getFASTagSavings(totalCost, data.tollPlazas.length)
    if (fastagSavings.shouldGetFASTag) {
      parts.push(`\n   💡 ${fastagSavings.recommendation}`)
    }
    parts.push(``) // Empty line for spacing
  } else {
    parts.push(`\n💰 TOLL INFORMATION: No toll plazas on this route`)
    parts.push(``) // Empty line
  }
  
  // Fuel cost
  parts.push(`⛽ Estimated fuel cost: ₹${data.estimatedFuelCost.toFixed(0)}`)
  
  // Speed cameras
  if (data.speedCameras.length > 0) {
    parts.push(`📷 Speed cameras: ${data.speedCameras.length} on route`)
  }
  
  // Road incidents
  if (data.roadIncidents.length > 0) {
    parts.push(`⚠️ Incidents: ${data.roadIncidents.length}`)
    data.roadIncidents.forEach(incident => {
      parts.push(`   • ${incident.type}: ${incident.description}`)
    })
  }
  
  // Road quality
  parts.push(`🛣️ Road quality: ${data.roadQuality.averageQuality}/10`)
  
  // Parking
  if (data.parkingInfo) {
    parts.push(`🅿️ Parking: ${data.parkingInfo.available ? 'Available' : 'Limited'}, ₹${data.parkingInfo.costPerHour}/hour`)
  }
  
  // Nearby POIs
  if (data.nearbyPOIs.length > 0) {
    const restaurants = data.nearbyPOIs.filter(p => p.type === 'restaurant')
    const fuel = data.nearbyPOIs.filter(p => p.type === 'fuel_station')
    if (restaurants.length > 0) parts.push(`🍽️ ${restaurants.length} restaurants nearby`)
    if (fuel.length > 0) parts.push(`⛽ ${fuel.length} fuel stations nearby`)
  }
  
  // ========== GOOGLE ENHANCED DATA (NEW) ==========
  // Air Quality & Pollen
  const googleHealth = formatGoogleDataForAI(data.airQuality || null, data.pollenInfo || null)
  if (googleHealth) {
    parts.push('')
    parts.push(googleHealth)
  }
  
  return parts.join('\n')
}

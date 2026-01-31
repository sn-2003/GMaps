/**
 * Location utility functions for Google Maps API
 * Handles geolocation, geocoding, and place search
 */

export interface Coordinates {
  latitude: number
  longitude: number
}

export interface LocationResult {
  coords: Coordinates
  accuracy: number
  timestamp: number
}

export interface GeocodeResult {
  name: string
  coords: [number, number] // [lng, lat]
  distance?: number // distance in meters from user
  placeId?: string
}

/**
 * Get user's current location using Geolocation API
 */
export async function getUserLocation(): Promise<LocationResult> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation is not supported by this browser'))
      return
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          coords: {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          },
          accuracy: position.coords.accuracy,
          timestamp: position.timestamp,
        })
      },
      (error) => {
        const errorMessage =
          error.code === 1
            ? 'Location permission denied. Please enable location access in your browser settings.'
            : error.code === 2
              ? 'Location unavailable. Please check your GPS/internet connection.'
              : 'An error occurred while getting your location.'
        reject(new Error(errorMessage))
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      }
    )
  })
}

/**
 * Convert Coordinates to [lng, lat] format
 */
export function coordsToMapbox(coords: Coordinates): [number, number] {
  return [coords.longitude, coords.latitude]
}

/**
 * Calculate Haversine distance between two coordinates in meters
 */
function haversineDistance(
  coord1: [number, number],
  coord2: [number, number]
): number {
  const R = 6371000 // Earth's radius in meters
  const lat1 = (coord1[1] * Math.PI) / 180
  const lat2 = (coord2[1] * Math.PI) / 180
  const deltaLat = ((coord2[1] - coord1[1]) * Math.PI) / 180
  const deltaLng = ((coord2[0] - coord1[0]) * Math.PI) / 180

  const a =
    Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
    Math.cos(lat1) *
      Math.cos(lat2) *
      Math.sin(deltaLng / 2) *
      Math.sin(deltaLng / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

/**
 * Geocode a destination using Google Geocoding API
 */
export async function geocodeDestination(
  query: string,
  apiKey: string,
  proximity?: [number, number]
): Promise<GeocodeResult[]> {
  try {
    const params = new URLSearchParams({
      address: query,
    })
    
    if (proximity) {
      params.append('lat', proximity[1].toString())
      params.append('lng', proximity[0].toString())
    }
    
    const url = `/api/geocode?${params.toString()}`

    const response = await fetch(url)
    const data = await response.json()
    
    if (data.status !== 'OK') {
      console.warn('[location] Geocoding status:', data.status)
      return []
    }

    return data.results.slice(0, 15).map((result: any) => ({
      name: result.formatted_address,
      coords: [result.geometry.location.lng, result.geometry.location.lat],
      placeId: result.place_id,
      distance: proximity
        ? haversineDistance(proximity, [
            result.geometry.location.lng,
            result.geometry.location.lat,
          ])
        : undefined,
    }))
  } catch (error) {
    console.error('[location] Geocoding error:', error)
    return []
  }
}

/**
 * Search for nearby places using Google Places API (Text Search)
 */
export async function searchNearbyPOIs(
  query: string,
  apiKey: string,
  userLocation: [number, number],
  radiusMeters: number = 10000
): Promise<GeocodeResult[]> {
  try {
    const params = new URLSearchParams({
      query: query,
      lat: userLocation[1].toString(),
      lng: userLocation[0].toString(),
      radius: radiusMeters.toString(),
    })

    const url = `/api/places-search?${params.toString()}`

    const response = await fetch(url)
    const data = await response.json()
    
    if (data.status !== 'OK' && data.status !== 'ZERO_RESULTS') {
      console.warn('[location] Places search status:', data.status)
      return []
    }

    if (!data.results || data.results.length === 0) {
      return []
    }

    return data.results.slice(0, 15).map((place: any) => ({
      name: place.name + ', ' + place.formatted_address,
      coords: [place.geometry.location.lng, place.geometry.location.lat],
      placeId: place.place_id,
      distance: haversineDistance(userLocation, [
        place.geometry.location.lng,
        place.geometry.location.lat,
      ]),
      // Enhanced details
      rating: place.rating,
      userRatingsTotal: place.user_ratings_total,
      priceLevel: place.price_level,
      openNow: place.opening_hours?.open_now,
      openingHours: place.opening_hours,
      types: place.types,
      businessStatus: place.business_status,
    }))
  } catch (error) {
    console.error('[location] Places search error:', error)
    return []
  }
}

/**
 * Hybrid search combining geocoding and nearby POI search
 * Returns results sorted by proximity to user
 */
export async function hybridSearch(
  query: string,
  apiKey: string,
  userLocation?: [number, number]
): Promise<GeocodeResult[]> {
  if (!userLocation) {
    return geocodeDestination(query, apiKey)
  }

  try {
    // Run both searches in parallel
    const [geocodeResults, poiResults] = await Promise.all([
      geocodeDestination(query, apiKey, userLocation),
      searchNearbyPOIs(query, apiKey, userLocation, 20000), // 20km radius
    ])

    // Combine results - prioritize POIs for generic searches (they're usually closer)
    let combined: GeocodeResult[]
    const isGenericSearch = /^(cafe|restaurant|gas.station|hospital|atm|pharmacy|kfc|mcdonald|starbucks|petrol|fuel)/i.test(query)
    
    if (isGenericSearch && poiResults.length > 0) {
      // For generic searches, prioritize nearby POIs
      combined = [...poiResults, ...geocodeResults]
    } else {
      // For specific addresses, prioritize geocode results
      combined = [...geocodeResults, ...poiResults]
    }
    
    // Deduplicate by place ID
    const uniqueMap = new Map<string, GeocodeResult>()
    
    combined.forEach((result) => {
      const key = result.placeId || `${result.name}-${Math.round(result.coords[0] * 100)}-${Math.round(result.coords[1] * 100)}`
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, result)
      }
    })

    // Sort by distance (nearest first) and return top 15
    return Array.from(uniqueMap.values())
      .sort((a, b) => (a.distance || Infinity) - (b.distance || Infinity))
      .slice(0, 15)
  } catch (error) {
    console.error('[location] Hybrid search error:', error)
    throw new Error('Failed to search for destinations.')
  }
}

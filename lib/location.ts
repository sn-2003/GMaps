/**
 * Location utility functions for getting user's current location
 * and geocoding destinations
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
 * Convert Coordinates to [lng, lat] format used by Mapbox
 */
export function coordsToMapbox(
  coords: Coordinates
): [number, number] {
  return [coords.longitude, coords.latitude]
}

/**
 * Convert Mapbox [lng, lat] to Coordinates
 */
export function mapboxToCoords(
  mapboxCoords: [number, number]
): Coordinates {
  return {
    longitude: mapboxCoords[0],
    latitude: mapboxCoords[1],
  }
}

export interface GeocodeResult {
  name: string
  coords: [number, number]
  distance?: number // distance in meters from user (for sorting)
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
 * Geocode a destination address using Mapbox Geocoding API
 * Biased toward Indian locations for better results
 */
export async function geocodeDestination(
  query: string,
  token: string,
  proximity?: [number, number]
): Promise<GeocodeResult[]> {
  try {
    // Default proximity to India (center: Delhi area) if not provided
    const defaultIndia: [number, number] = [77.2090, 28.6139] // Delhi coordinates
    const proximityCoords = proximity || defaultIndia
    const proximityParam = `&proximity=${proximityCoords[0]},${proximityCoords[1]}`
    
    // Add country bias for India
    const countryParam = '&country=IN'
    
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(
      query
    )}.json?access_token=${token}${proximityParam}${countryParam}&limit=15`

    const response = await fetch(url)
    if (!response.ok) {
      throw new Error(`Geocoding error: ${response.statusText}`)
    }

    const data = (await response.json()) as {
      features: Array<{ center: [number, number]; place_name: string }>
    }

    // Map and calculate distances from user location for sorting
    return data.features.map((feature) => ({
      name: feature.place_name,
      coords: feature.center,
      distance: haversineDistance(proximityCoords, feature.center),
    }))
  } catch (error) {
    console.error('[v0] Geocoding error:', error)
    throw new Error('Failed to find destination. Please try a different address.')
  }
}

/**
 * Search for nearby POIs matching query (cafes, restaurants, shops, etc.)
 * Uses Mapbox Geocoding with poi category filtering
 */
export async function searchNearbyPOIs(
  query: string,
  token: string,
  userLocation: [number, number],
  radiusKm: number = 10
): Promise<GeocodeResult[]> {
  try {
    // Use Mapbox Geocoding with type filtering for POIs
    const proximityParam = `&proximity=${userLocation[0]},${userLocation[1]}`
    const countryParam = '&country=IN'
    const typeParam = '&types=poi'
    
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(
      query
    )}.json?access_token=${token}${proximityParam}${countryParam}${typeParam}&limit=15`

    const response = await fetch(url)
    if (!response.ok) {
      throw new Error(`POI search error: ${response.statusText}`)
    }

    const data = (await response.json()) as {
      features: Array<{ center: [number, number]; place_name: string }>
    }

    // Calculate distances and filter by radius
    const results = data.features
      .map((feature) => ({
        name: feature.place_name,
        coords: feature.center,
        distance: haversineDistance(userLocation, feature.center),
      }))
      .filter((result) => result.distance! <= radiusKm * 1000)

    return results
  } catch (error) {
    console.error('[v0] POI search error:', error)
    return [] // Gracefully return empty array if POI search fails
  }
}

/**
 * Hybrid search: combines geocoding and nearby POI search
 * Returns results sorted by proximity to user location
 */
export async function hybridSearch(
  query: string,
  token: string,
  userLocation?: [number, number]
): Promise<GeocodeResult[]> {
  if (!userLocation) {
    // Fallback to geocoding only if no user location
    return geocodeDestination(query, token)
  }

  try {
    // Run both searches in parallel
    const [geocodeResults, poiResults] = await Promise.all([
      geocodeDestination(query, token, userLocation),
      searchNearbyPOIs(query, token, userLocation, 20), // 20km radius for POIs
    ])

    // Combine results and remove duplicates (by name)
    const combined = [...geocodeResults, ...poiResults]
    const uniqueMap = new Map<string, GeocodeResult>()
    
    combined.forEach((result) => {
      // Use a key combining name and approximate location
      const key = `${result.name}-${Math.round(result.coords[0] * 100)}-${Math.round(result.coords[1] * 100)}`
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, result)
      }
    })

    // Sort by distance and return top 15
    const results = Array.from(uniqueMap.values())
      .sort((a, b) => (a.distance || 0) - (b.distance || 0))
      .slice(0, 15)

    return results
  } catch (error) {
    console.error('[v0] Hybrid search error:', error)
    throw new Error('Failed to search for destinations.')
  }
}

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

/**
 * Geocode a destination address using Mapbox Geocoding API
 * Biased toward Indian locations for better results
 */
export async function geocodeDestination(
  query: string,
  token: string,
  proximity?: [number, number]
): Promise<[number, number][]> {
  try {
    // Default proximity to India (center: Delhi area) if not provided
    const defaultIndia: [number, number] = [77.2090, 28.6139] // Delhi coordinates
    const proximityParam = proximity
      ? `&proximity=${proximity[0]},${proximity[1]}`
      : `&proximity=${defaultIndia[0]},${defaultIndia[1]}`
    
    // Add country bias for India
    const countryParam = '&country=IN'
    
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(
      query
    )}.json?access_token=${token}${proximityParam}${countryParam}&limit=10`

    const response = await fetch(url)
    if (!response.ok) {
      throw new Error(`Geocoding error: ${response.statusText}`)
    }

    const data = (await response.json()) as {
      features: Array<{ center: [number, number]; place_name: string }>
    }

    return data.features.map((feature) => feature.center)
  } catch (error) {
    console.error('[v0] Geocoding error:', error)
    throw new Error('Failed to find destination. Please try a different address.')
  }
}

import mapboxgl from 'mapbox-gl'

/**
 * Draws a route polyline on the map using Mapbox Directions API
 * @param map - Mapbox map instance
 * @param source - [longitude, latitude] of starting point
 * @param destination - [longitude, latitude] of ending point
 */
export async function drawRoute(
  map: mapboxgl.Map,
  source: [number, number],
  destination: [number, number]
): Promise<void> {
  try {
    // Check if token is available
    const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN
    if (!token) {
      throw new Error(
        'Mapbox token is not configured. Please add NEXT_PUBLIC_MAPBOX_TOKEN to your environment variables.'
      )
    }

    // Fetch directions from Mapbox Directions API
    const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${source[0]},${source[1]};${destination[0]},${destination[1]}?steps=true&geometries=geojson&access_token=${token}`

    const response = await fetch(url)
    if (!response.ok) {
      throw new Error(`Directions API error: ${response.statusText}`)
    }

    const data = await response.json()

    if (!data.routes || data.routes.length === 0) {
      throw new Error('No route found')
    }

    // Extract the first route
    const route = data.routes[0]
    const coordinates = route.geometry.coordinates

    // Add source layer if it doesn't exist
    if (!map.getSource('route')) {
      map.addSource('route', {
        type: 'geojson',
        data: {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: coordinates,
          },
          properties: {},
        },
      })
    }

    // Add route layer if it doesn't exist
    if (!map.getLayer('route')) {
      map.addLayer({
        id: 'route',
        type: 'line',
        source: 'route',
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': '#3b82f6',
          'line-width': 5,
          'line-opacity': 0.8,
        },
      })
    }

    // Add source marker
    addMarker(map, source, 'source')

    // Add destination marker
    addMarker(map, destination, 'destination')

    // Fit map to route bounds
    const bounds = calculateBounds(coordinates)
    map.fitBounds(bounds, { padding: 50 })

    console.log('[v0] Route visualization complete')
  } catch (error) {
    console.error('[v0] Error in drawRoute:', error)
    throw error
  }
}

/**
 * Adds a marker to the map
 * @param map - Mapbox map instance
 * @param coordinates - [longitude, latitude]
 * @param type - 'source' or 'destination'
 */
function addMarker(
  map: mapboxgl.Map,
  coordinates: [number, number],
  type: 'source' | 'destination'
): void {
  const el = document.createElement('div')
  el.className = `marker marker-${type}`
  el.style.width = '30px'
  el.style.height = '30px'
  el.style.backgroundSize = '100%'
  el.style.backgroundImage = `url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${type === 'source' ? '%23059669' : '%23dc2626'}"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8z"/></svg>')`

  new mapboxgl.Marker(el).setLngLat(coordinates).addTo(map)
}

/**
 * Calculates bounding box from an array of coordinates
 * @param coordinates - Array of [longitude, latitude] pairs
 * @returns [minLng, minLat, maxLng, maxLat]
 */
function calculateBounds(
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

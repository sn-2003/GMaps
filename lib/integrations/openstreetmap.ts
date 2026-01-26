/**
 * OpenStreetMap Integration
 * Fetch rich road data from OpenStreetMap using Overpass API
 * 
 * OSM provides:
 * - Road types, surfaces, lanes, width
 * - Speed limits
 * - POI data (fuel stations, restaurants, hotels)
 * - Amenities along route
 */

interface OSMRoadData {
  type: string // 'motorway', 'trunk', 'primary', 'secondary', 'residential'
  surface: string // 'asphalt', 'concrete', 'unpaved'
  lanes: number
  maxSpeed: number | null // km/h
  lit: boolean // Street lighting
  oneway: boolean
  name: string
}

interface OSMPOI {
  id: number
  type: string
  name: string
  location: [number, number]
  tags: Record<string, string>
}

/**
 * Query Overpass API for road data along route
 */
export async function getOSMRoadDataForRoute(
  coordinates: [number, number][]
): Promise<OSMRoadData[]> {
  // Build bounding box from coordinates
  const lats = coordinates.map(c => c[1])
  const lngs = coordinates.map(c => c[0])
  const bbox = {
    minLat: Math.min(...lats) - 0.01,
    maxLat: Math.max(...lats) + 0.01,
    minLng: Math.min(...lngs) - 0.01,
    maxLng: Math.max(...lngs) + 0.01,
  }
  
  // Overpass QL query
  const query = `
    [out:json];
    (
      way["highway"](${bbox.minLat},${bbox.minLng},${bbox.maxLat},${bbox.maxLng});
    );
    out body;
    >;
    out skel qt;
  `
  
  try {
    const response = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body: query,
    })
    
    if (!response.ok) {
      throw new Error(`Overpass API error: ${response.status}`)
    }
    
    const data = await response.json()
    
    // Parse OSM data
    const roads: OSMRoadData[] = []
    
    data.elements?.forEach((element: any) => {
      if (element.type === 'way' && element.tags?.highway) {
        roads.push({
          type: element.tags.highway,
          surface: element.tags.surface || 'asphalt',
          lanes: parseInt(element.tags.lanes) || 2,
          maxSpeed: element.tags.maxspeed ? parseInt(element.tags.maxspeed) : null,
          lit: element.tags.lit === 'yes',
          oneway: element.tags.oneway === 'yes',
          name: element.tags.name || 'Unnamed road',
        })
      }
    })
    
    return roads
  } catch (error) {
    console.error('[OSM] Failed to fetch road data:', error)
    return []
  }
}

/**
 * Query Overpass API for POIs along route
 */
export async function getOSMPOIsAlongRoute(
  coordinates: [number, number][],
  poiType: string // 'fuel', 'restaurant', 'hotel', 'parking'
): Promise<OSMPOI[]> {
  const lats = coordinates.map(c => c[1])
  const lngs = coordinates.map(c => c[0])
  const bbox = {
    minLat: Math.min(...lats) - 0.02,
    maxLat: Math.max(...lats) + 0.02,
    minLng: Math.min(...lngs) - 0.02,
    maxLng: Math.max(...lngs) + 0.02,
  }
  
  // Map POI type to OSM tags
  const tagMap: Record<string, string> = {
    fuel: 'amenity=fuel',
    restaurant: 'amenity=restaurant',
    hotel: 'tourism=hotel',
    parking: 'amenity=parking',
    cafe: 'amenity=cafe',
    hospital: 'amenity=hospital',
  }
  
  const tag = tagMap[poiType] || 'amenity=restaurant'
  
  const query = `
    [out:json];
    (
      node[${tag}](${bbox.minLat},${bbox.minLng},${bbox.maxLat},${bbox.maxLng});
    );
    out body;
  `
  
  try {
    const response = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body: query,
    })
    
    if (!response.ok) {
      throw new Error(`Overpass API error: ${response.status}`)
    }
    
    const data = await response.json()
    
    // Parse POIs
    const pois: OSMPOI[] = []
    
    data.elements?.forEach((element: any) => {
      if (element.type === 'node') {
        pois.push({
          id: element.id,
          type: poiType,
          name: element.tags?.name || `Unnamed ${poiType}`,
          location: [element.lon, element.lat],
          tags: element.tags || {},
        })
      }
    })
    
    return pois
  } catch (error) {
    console.error('[OSM] Failed to fetch POIs:', error)
    return []
  }
}

/**
 * Get speed limit data from OSM
 */
export async function getOSMSpeedLimits(
  coordinates: [number, number][]
): Promise<Array<{ location: [number, number]; speedLimit: number }>> {
  const roads = await getOSMRoadDataForRoute(coordinates)
  
  return roads
    .filter(r => r.maxSpeed !== null)
    .map((r, i) => ({
      location: coordinates[Math.floor(i * coordinates.length / roads.length)],
      speedLimit: r.maxSpeed!,
    }))
}

/**
 * Calculate road quality score from OSM data
 */
export function calculateRoadQualityFromOSM(road: OSMRoadData): number {
  let score = 10
  
  // Deduct points for poor surface
  if (road.surface === 'unpaved') score -= 4
  else if (road.surface === 'gravel') score -= 3
  else if (road.surface === 'dirt') score -= 5
  
  // Deduct for narrow roads
  if (road.lanes === 1) score -= 2
  
  // Add points for lit roads
  if (road.lit) score += 1
  
  // Deduct for lower-tier roads
  if (road.type === 'residential') score -= 1
  else if (road.type === 'motorway' || road.type === 'trunk') score += 1
  
  return Math.max(0, Math.min(10, score))
}

/**
 * Get comprehensive road info from OSM
 */
export async function enrichRouteWithOSM(
  coordinates: [number, number][]
): Promise<{
  roads: OSMRoadData[]
  avgQuality: number
  pois: {
    fuel: OSMPOI[]
    restaurants: OSMPOI[]
    hotels: OSMPOI[]
  }
}> {
  const [roads, fuel, restaurants, hotels] = await Promise.all([
    getOSMRoadDataForRoute(coordinates),
    getOSMPOIsAlongRoute(coordinates, 'fuel'),
    getOSMPOIsAlongRoute(coordinates, 'restaurant'),
    getOSMPOIsAlongRoute(coordinates, 'hotel'),
  ])
  
  const avgQuality = roads.length > 0
    ? roads.reduce((sum, r) => sum + calculateRoadQualityFromOSM(r), 0) / roads.length
    : 7.0
  
  return {
    roads,
    avgQuality,
    pois: {
      fuel,
      restaurants,
      hotels,
    },
  }
}

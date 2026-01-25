import { NextRequest } from 'next/server'

interface LatLngArr extends Array<number> {
  0: number // lng
  1: number // lat
}

function toLatLng(latlng: LatLngArr) {
  return { latitude: latlng[1], longitude: latlng[0] }
}

function sumTollCost(tollInfo?: any): { amount: number | null; currency?: string } {
  if (!tollInfo || !Array.isArray(tollInfo.estimatedPrice)) return { amount: null }
  let amount = 0
  let currency = tollInfo.estimatedPrice[0]?.currencyCode
  tollInfo.estimatedPrice.forEach((p: any) => {
    const units = Number(p.units || 0)
    const nanos = Number(p.nanos || 0) / 1e9
    amount += units + nanos
    if (!currency && p.currencyCode) currency = p.currencyCode
  })
  return { amount: amount || null, currency }
}

function detectFeatures(steps: any[], legs: any[]) {
  let tollCount = 0
  let flyoverCount = 0
  let tunnelCount = 0
  let trafficSignalCount = 0
  let uTurnCount = 0
  let sharpTurnCount = 0
  
  const roadTypes: { [key: string]: number } = {}
  const roadNames: string[] = []
  let narrowRoadSegments = 0
  let totalDistance = 0

  for (const step of steps || []) {
    const instr: string = (step.navigationInstruction?.instructions || '').toLowerCase()
    const maneuver: string = (step.navigationInstruction?.maneuver || '').toLowerCase()
    
    // Count tolls
    if (instr.includes('toll') || instr.includes('toll plaza') || instr.includes('toll booth')) {
      tollCount++
    }
    
    // Count flyovers/bridges
    if (instr.includes('flyover') || instr.includes('overpass') || instr.includes('bridge') || 
        maneuver.includes('ramp')) {
      flyoverCount++
    }
    
    // Count tunnels
    if (instr.includes('tunnel') || instr.includes('underpass')) {
      tunnelCount++
    }
    
    // Count traffic signals
    if (instr.includes('traffic light') || instr.includes('signal') || instr.includes('traffic signal')) {
      trafficSignalCount++
    }
    
    // Count U-turns
    if (maneuver.includes('u-turn') || instr.includes('u-turn') || instr.includes('u turn')) {
      uTurnCount++
    }
    
    // Count sharp turns
    if (maneuver.includes('sharp') || instr.includes('sharp turn') || instr.includes('hairpin')) {
      sharpTurnCount++
    }
    
    // Detect road types
    if (instr.includes('highway') || instr.includes('expressway') || instr.includes('motorway')) {
      roadTypes['highway'] = (roadTypes['highway'] || 0) + 1
    } else if (instr.includes('service road') || instr.includes('frontage')) {
      roadTypes['service_road'] = (roadTypes['service_road'] || 0) + 1
    } else if (instr.includes('local') || instr.includes('street') || instr.includes('lane')) {
      roadTypes['local'] = (roadTypes['local'] || 0) + 1
      // Assume local roads might be narrower
      narrowRoadSegments++
    }
    
    // Extract road names
    const roadNameMatch = instr.match(/(?:on|onto|via|take)\s+([A-Z][A-Za-z0-9\s-]+(?:road|street|avenue|highway|expressway|route|NH|SH))/i)
    if (roadNameMatch && roadNameMatch[1]) {
      const name = roadNameMatch[1].trim()
      if (name.length > 2 && !roadNames.includes(name)) {
        roadNames.push(name)
      }
    }
  }

  // Analyze legs for additional info
  for (const leg of legs || []) {
    totalDistance += leg.distanceMeters || 0
  }

  return {
    tollCount,
    flyoverCount,
    tunnelCount,
    trafficSignalCount,
    uTurnCount,
    sharpTurnCount,
    roadTypes,
    narrowRoadSegments,
    majorRoads: roadNames.slice(0, 5), // Top 5 major roads
    hasHighway: (roadTypes['highway'] || 0) > 0,
    hasToll: tollCount > 0,
    hasFlyover: flyoverCount > 0,
    hasTunnel: tunnelCount > 0,
    routeComplexity: sharpTurnCount + uTurnCount > 5 ? 'complex' : 'simple',
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { source, destination, waypoints } = body as {
      source: LatLngArr
      destination: LatLngArr
      waypoints?: LatLngArr[]
    }

    if (!source || !destination) {
      return Response.json({ error: 'Missing source or destination' }, { status: 400 })
    }

    const apiKey = process.env.GOOGLE_ROUTES_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
    if (!apiKey) {
      return Response.json({ error: 'Missing Google Routes API key' }, { status: 500 })
    }

    const url = 'https://routes.googleapis.com/directions/v2:computeRoutes'

    const computeReq = {
      origin: { location: { latLng: toLatLng(source) } },
      destination: { location: { latLng: toLatLng(destination) } },
      intermediates: (waypoints || []).map((wp) => ({ location: { latLng: toLatLng(wp) } })),
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE',
      computeAlternativeRoutes: false,
      // Request toll calculations
      extraComputations: ['TOLLS'],
      // polyline omitted since we don't request it in the field mask
    }

    const fieldMask = [
      'routes.distanceMeters',
      'routes.duration',
      'routes.travelAdvisory',
      'routes.legs.steps.navigationInstruction',
      'routes.legs.steps.localizedValues',
      'routes.legs.localizedValues',
    ].join(',')

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': fieldMask,
      },
      body: JSON.stringify(computeReq),
    })

    if (!res.ok) {
      const text = await res.text()
      console.error('[route-details] Google API error:', res.status, text)
      return Response.json({ error: 'Failed to fetch route details' }, { status: 502 })
    }

    const data = await res.json()
    const route = data?.routes?.[0]
    if (!route) {
      return Response.json({ error: 'No route found' }, { status: 404 })
    }

    // Debug: log the raw toll info to understand structure
    console.log('[route-details] Raw travelAdvisory:', JSON.stringify(route.travelAdvisory, null, 2))
    
    const toll = sumTollCost(route.travelAdvisory?.tollInfo)
    const steps = (route.legs || []).flatMap((leg: any) => leg.steps || [])
    const features = detectFeatures(steps, route.legs)

    console.log('[route-details] Parsed toll:', toll)
    console.log('[route-details] Features detected:', features)

    return Response.json({
      distanceMeters: route.distanceMeters,
      durationSeconds: route.duration ? Number(route.duration.replace('s', '')) : null,
      toll,
      features,
    })
  } catch (error) {
    console.error('[route-details] Error:', error)
    return Response.json({ error: 'Route details error' }, { status: 500 })
  }
}

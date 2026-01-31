/**
 * Places Nearby Search API - Search for multiple places near a location
 */

import { NextRequest, NextResponse } from 'next/server'

export const runtime = 'edge'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const searchParams = req.nextUrl.searchParams
    const query = searchParams.get('query')
    const lat = searchParams.get('lat')
    const lng = searchParams.get('lng')
    const radius = searchParams.get('radius') || '5000' // Default 5km

    if (!query || !lat || !lng) {
      return NextResponse.json({ error: 'Missing required parameters' }, { status: 400 })
    }

    const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
    if (!apiKey) {
      return NextResponse.json({ error: 'Google Maps API key not configured' }, { status: 500 })
    }

    // Use Places Text Search API for better results with query matching
    const url = `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(query)}&location=${lat},${lng}&radius=${radius}&key=${apiKey}`

    const response = await fetch(url)
    const data = await response.json()

    if (data.status !== 'OK' && data.status !== 'ZERO_RESULTS') {
      console.error('[places-nearby] Google API error:', data.status, data.error_message)
      return NextResponse.json({ error: data.error_message || 'Failed to search places' }, { status: 400 })
    }

    // Transform results to consistent format
    const results = (data.results || []).map((place: any) => ({
      placeId: place.place_id,
      name: place.name,
      coords: [place.geometry.location.lng, place.geometry.location.lat],
      address: place.formatted_address,
      rating: place.rating,
      userRatingsTotal: place.user_ratings_total,
      priceLevel: place.price_level,
      types: place.types,
      isOpen: place.opening_hours?.open_now,
      photos: place.photos?.slice(0, 1).map((p: any) => ({
        reference: p.photo_reference,
        width: p.width,
        height: p.height,
      })),
    }))

    return NextResponse.json({ results, status: data.status })
  } catch (error: any) {
    console.error('[places-nearby] Error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

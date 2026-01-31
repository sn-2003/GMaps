/**
 * Place Details API - Proxy to Google Places API to avoid CORS issues
 */

import { NextRequest, NextResponse } from 'next/server'

export const runtime = 'edge'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const searchParams = req.nextUrl.searchParams
    const placeId = searchParams.get('place_id')
    
    if (!placeId) {
      return NextResponse.json({ error: 'Missing place_id parameter' }, { status: 400 })
    }

    const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
    if (!apiKey) {
      return NextResponse.json({ error: 'Google Maps API key not configured' }, { status: 500 })
    }

    const fields = 'name,formatted_address,formatted_phone_number,website,opening_hours,photos,rating,user_ratings_total,price_level,geometry'
    const url = `https://maps.googleapis.com/maps/api/place/details/json?place_id=${placeId}&fields=${fields}&key=${apiKey}`

    const response = await fetch(url)
    const data = await response.json()

    if (data.status !== 'OK') {
      console.error('[place-details] Google API error:', data.status, data.error_message)
      return NextResponse.json({ error: data.error_message || 'Failed to fetch place details' }, { status: 400 })
    }

    return NextResponse.json(data.result)
  } catch (error: any) {
    console.error('[place-details] Error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

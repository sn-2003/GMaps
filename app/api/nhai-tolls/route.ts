/**
 * NHAI Toll Data API Route (Server-Side Proxy)
 * Bypasses CORS by proxying requests through Next.js backend
 */

import { NextRequest, NextResponse } from 'next/server'

const NHAI_BASE_URL = 'https://api.data.gov.in/resource/3b01bcb8-0b14-4abf-b6f2-c1bfd384ba69'
const NHAI_API_KEY = process.env.NHAI_API_KEY || 'demo'

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams
    const limit = searchParams.get('limit') || '1000'
    
    console.log('[NHAI API] Fetching toll plaza data...')
    
    const response = await fetch(
      `${NHAI_BASE_URL}?api-key=${NHAI_API_KEY}&format=json&limit=${limit}`,
      {
        headers: {
          'Accept': 'application/json',
        },
        next: { revalidate: 86400 }, // Cache for 24 hours
      }
    )

    if (!response.ok) {
      console.error(`[NHAI API] Error: ${response.status}`)
      
      // Return fallback data if API fails
      return NextResponse.json({
        success: false,
        error: 'NHAI API unavailable',
        fallback: true,
        records: getFallbackTollData(),
      })
    }

    const data = await response.json()
    console.log(`[NHAI API] Fetched ${data.records?.length || 0} toll plazas`)

    return NextResponse.json({
      success: true,
      records: data.records || [],
      total: data.total || 0,
    })
  } catch (error) {
    console.error('[NHAI API] Fetch error:', error)
    
    return NextResponse.json({
      success: false,
      error: 'Failed to fetch toll data',
      fallback: true,
      records: getFallbackTollData(),
    })
  }
}

/**
 * Fallback toll data when API is unavailable
 */
function getFallbackTollData() {
  return [
    {
      toll_plaza_name: 'Khalapur Toll Plaza',
      state: 'Maharashtra',
      nh_number: 'NH48',
      latitude: 18.8645,
      longitude: 73.1865,
      user_fee_car_jeep_van: 295,
      user_fee_return: 440,
      monthly_pass: 5900,
      commercial_vehicle_fee: 1025,
      payment_modes: 'FASTag,Cash,Card',
      concessionaire: 'IRB Infrastructure',
      chainage_from: 47.5,
      chainage_to: 94.0,
      plaza_type: 'Main Line',
      operational_status: 'Active',
      last_updated: '2026-01-15',
    },
    {
      toll_plaza_name: 'Talegaon Toll Plaza',
      state: 'Maharashtra',
      nh_number: 'NH48',
      latitude: 18.7350,
      longitude: 73.6742,
      user_fee_car_jeep_van: 75,
      user_fee_return: 115,
      monthly_pass: 1900,
      commercial_vehicle_fee: 245,
      payment_modes: 'FASTag,Cash',
      concessionaire: 'IRB Infrastructure',
      chainage_from: 94.0,
      chainage_to: 146.0,
      plaza_type: 'Main Line',
      operational_status: 'Active',
      last_updated: '2026-01-15',
    },
    {
      toll_plaza_name: 'Urse Toll Plaza',
      state: 'Maharashtra',
      nh_number: 'NH48',
      latitude: 18.6850,
      longitude: 73.4950,
      user_fee_car_jeep_van: 75,
      user_fee_return: 115,
      monthly_pass: 1900,
      commercial_vehicle_fee: 245,
      payment_modes: 'FASTag,Cash,Card',
      concessionaire: 'IRB Infrastructure',
      chainage_from: 70.0,
      chainage_to: 94.0,
      plaza_type: 'Main Line',
      operational_status: 'Active',
      last_updated: '2026-01-15',
    },
    {
      toll_plaza_name: 'Kherki Daula Toll Plaza',
      state: 'Haryana',
      nh_number: 'NH48',
      latitude: 28.3894,
      longitude: 76.8474,
      user_fee_car_jeep_van: 105,
      user_fee_return: 160,
      monthly_pass: 2650,
      commercial_vehicle_fee: 350,
      payment_modes: 'FASTag,Cash,Card',
      concessionaire: 'Millennium City Expressway',
      chainage_from: 8.0,
      chainage_to: 28.0,
      plaza_type: 'Main Line',
      operational_status: 'Active',
      last_updated: '2026-01-15',
    },
    {
      toll_plaza_name: 'Shahjahanpur Toll Plaza',
      state: 'Rajasthan',
      nh_number: 'NH48',
      latitude: 27.8899,
      longitude: 76.6173,
      user_fee_car_jeep_van: 85,
      user_fee_return: 130,
      monthly_pass: 2150,
      commercial_vehicle_fee: 280,
      payment_modes: 'FASTag,Cash',
      concessionaire: 'NHAI',
      chainage_from: 200.0,
      chainage_to: 250.0,
      plaza_type: 'Main Line',
      operational_status: 'Active',
      last_updated: '2026-01-15',
    },
    {
      toll_plaza_name: 'Attibele Toll Plaza',
      state: 'Karnataka',
      nh_number: 'NH44',
      latitude: 12.7990,
      longitude: 77.7708,
      user_fee_car_jeep_van: 140,
      user_fee_return: 210,
      monthly_pass: 3550,
      commercial_vehicle_fee: 460,
      payment_modes: 'FASTag,Cash,Card',
      concessionaire: 'L&T Infrastructure',
      chainage_from: 25.0,
      chainage_to: 60.0,
      plaza_type: 'Main Line',
      operational_status: 'Active',
      last_updated: '2026-01-15',
    },
    {
      toll_plaza_name: 'Dandi Toll Plaza',
      state: 'Gujarat',
      nh_number: 'NH48',
      latitude: 22.1374,
      longitude: 72.9658,
      user_fee_car_jeep_van: 115,
      user_fee_return: 175,
      monthly_pass: 2900,
      commercial_vehicle_fee: 380,
      payment_modes: 'FASTag,Cash',
      concessionaire: 'NHAI',
      chainage_from: 450.0,
      chainage_to: 500.0,
      plaza_type: 'Main Line',
      operational_status: 'Active',
      last_updated: '2026-01-15',
    },
    {
      toll_plaza_name: 'Jadcherla Toll Plaza',
      state: 'Telangana',
      nh_number: 'NH44',
      latitude: 16.7619,
      longitude: 78.1577,
      user_fee_car_jeep_van: 95,
      user_fee_return: 145,
      monthly_pass: 2400,
      commercial_vehicle_fee: 315,
      payment_modes: 'FASTag,Cash,Card',
      concessionaire: 'GMR Highways',
      chainage_from: 120.0,
      chainage_to: 180.0,
      plaza_type: 'Main Line',
      operational_status: 'Active',
      last_updated: '2026-01-15',
    },
  ]
}

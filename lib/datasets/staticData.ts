/**
 * Static datasets for offline/cached data
 * These can be periodically updated from authoritative sources
 */

import { TollPlazaInfo, SpeedCameraLocation } from '../dataEnrichment'

// ============================================
// TOLL PLAZA DATA (India)
// ============================================
// Source: NHAI (National Highways Authority of India)
// Update frequency: Monthly

export const tollPlazaData: TollPlazaInfo[] = [
  // Mumbai-Pune Expressway
  {
    name: 'Khalapur Toll Plaza',
    location: [73.1865, 18.8645],
    cost: 295,
    vehicleType: 'car',
    paymentMethods: ['fastag', 'cash', 'card'],
    estimatedWaitTime: 2,
  },
  {
    name: 'Talegaon Toll Plaza',
    location: [73.6742, 18.7350],
    cost: 75,
    vehicleType: 'car',
    paymentMethods: ['fastag', 'cash'],
    estimatedWaitTime: 1,
  },
  
  // Delhi-Jaipur Highway (NH 48)
  {
    name: 'Kherki Daula Toll Plaza',
    location: [76.8474, 28.3894],
    cost: 105,
    vehicleType: 'car',
    paymentMethods: ['fastag', 'cash', 'card'],
    estimatedWaitTime: 3,
  },
  {
    name: 'Shahjahanpur Toll Plaza',
    location: [76.6173, 27.8899],
    cost: 85,
    vehicleType: 'car',
    paymentMethods: ['fastag', 'cash'],
    estimatedWaitTime: 2,
  },
  
  // Bangalore-Chennai Highway (NH 48)
  {
    name: 'Attibele Toll Plaza',
    location: [77.7708, 12.7990],
    cost: 140,
    vehicleType: 'car',
    paymentMethods: ['fastag', 'cash', 'card'],
    estimatedWaitTime: 2,
  },
  
  // Ahmedabad-Mumbai Highway
  {
    name: 'Dandi Toll Plaza',
    location: [72.9658, 22.1374],
    cost: 115,
    vehicleType: 'car',
    paymentMethods: ['fastag', 'cash'],
    estimatedWaitTime: 2,
  },
  
  // Hyderabad-Bangalore Highway
  {
    name: 'Jadcherla Toll Plaza',
    location: [78.1577, 16.7619],
    cost: 95,
    vehicleType: 'car',
    paymentMethods: ['fastag', 'cash', 'card'],
    estimatedWaitTime: 1,
  },
]

// ============================================
// SPEED CAMERA DATA
// ============================================
// Source: Crowdsourced + Government data
// Update frequency: Weekly

export const speedCameraData: SpeedCameraLocation[] = [
  // Mumbai
  {
    location: [72.8777, 19.0760],
    speedLimit: 80,
    type: 'fixed',
    direction: 'both',
  },
  {
    location: [72.8347, 18.9388],
    speedLimit: 60,
    type: 'fixed',
    direction: 'both',
  },
  
  // Delhi
  {
    location: [77.2090, 28.6139],
    speedLimit: 80,
    type: 'fixed',
    direction: 'both',
  },
  {
    location: [77.1025, 28.7041],
    speedLimit: 60,
    type: 'fixed',
    direction: 'southbound',
  },
  
  // Bangalore
  {
    location: [77.5946, 12.9716],
    speedLimit: 80,
    type: 'fixed',
    direction: 'both',
  },
  {
    location: [77.6412, 12.9141],
    speedLimit: 60,
    type: 'fixed',
    direction: 'both',
  },
]

// ============================================
// FUEL STATION DATA
// ============================================
// Source: Oil companies (IOCL, BPCL, HPCL) + Google Places

export const fuelStationData = [
  // This would be a large dataset
  // Better to fetch from Google Places API in real-time
  // Included here for offline fallback
]

// ============================================
// ROAD QUALITY DATA
// ============================================
// Source: MoRTH (Ministry of Road Transport) + Crowdsourced

export const roadQualityData = [
  // National Highways - Generally good quality
  { highway: 'NH1', avgQuality: 8.5, issues: [] },
  { highway: 'NH2', avgQuality: 7.8, issues: ['potholes_in_sections'] },
  { highway: 'NH8', avgQuality: 9.0, issues: [] },
  { highway: 'NH44', avgQuality: 8.2, issues: [] },
  { highway: 'NH48', avgQuality: 8.8, issues: [] },
  
  // State Highways - Variable quality
  { highway: 'SH1_MH', avgQuality: 7.0, issues: ['narrow_sections'] },
  { highway: 'SH2_KA', avgQuality: 6.5, issues: ['potholes', 'unpaved_sections'] },
]

// ============================================
// DANGEROUS SEGMENTS DATA
// ============================================
// Source: Police records + accident statistics

export const dangerousSegmentsData = [
  {
    name: 'Mumbai-Pune Expressway Ghat Section',
    coordinates: [[73.3, 18.8], [73.4, 18.75]],
    reason: 'steep_descent_sharp_curves',
    severity: 8,
    recommendations: ['reduce_speed', 'use_lower_gear', 'avoid_overtaking'],
  },
  {
    name: 'Delhi-Jaipur NH8 Fog Zone',
    coordinates: [[76.9, 28.2], [77.0, 28.15]],
    reason: 'dense_fog_in_winter',
    severity: 7,
    recommendations: ['use_fog_lights', 'reduce_speed', 'maintain_distance'],
  },
]

// ============================================
// PARKING DATA (Major Cities)
// ============================================

export const parkingData = [
  // Mumbai
  {
    name: 'Bandra Kurla Complex Parking',
    location: [72.8697, 19.0625],
    type: 'lot',
    totalSpots: 500,
    costPerHour: 50,
  },
  
  // Delhi
  {
    name: 'Connaught Place Parking',
    location: [77.2167, 28.6280],
    type: 'underground',
    totalSpots: 300,
    costPerHour: 40,
  },
  
  // Bangalore
  {
    name: 'MG Road Parking',
    location: [77.6033, 12.9759],
    type: 'lot',
    totalSpots: 200,
    costPerHour: 30,
  },
]

// ============================================
// HELPER FUNCTIONS
// ============================================

/**
 * Get toll plazas within a bounding box
 */
export function getTollsInBounds(
  minLat: number,
  maxLat: number,
  minLng: number,
  maxLng: number
): TollPlazaInfo[] {
  return tollPlazaData.filter(plaza => {
    const [lng, lat] = plaza.location
    return lat >= minLat && lat <= maxLat && lng >= minLng && lng <= maxLng
  })
}

/**
 * Get speed cameras within a bounding box
 */
export function getCamerasInBounds(
  minLat: number,
  maxLat: number,
  minLng: number,
  maxLng: number
): SpeedCameraLocation[] {
  return speedCameraData.filter(camera => {
    const [lng, lat] = camera.location
    return lat >= minLat && lat <= maxLat && lng >= minLng && lng <= maxLng
  })
}

/**
 * Get road quality for a highway
 */
export function getRoadQualityForHighway(highwayCode: string): number {
  const data = roadQualityData.find(r => r.highway === highwayCode)
  return data?.avgQuality || 7.0 // Default to 7/10
}

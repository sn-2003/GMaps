'use client'

import React, { useMemo, useState } from 'react'

type Step = {
  instruction: string
  distance: number
  duration: number
  maneuver: { location: [number, number]; type?: string; modifier?: string }
}

function calculateDistance(pos1: [number, number], pos2: [number, number]): number {
  const [lon1, lat1] = pos1
  const [lon2, lat2] = pos2
  const R = 6371e3 // Earth's radius in meters
  const φ1 = (lat1 * Math.PI) / 180
  const φ2 = (lat2 * Math.PI) / 180
  const Δφ = ((lat2 - lat1) * Math.PI) / 180
  const Δλ = ((lon2 - lon1) * Math.PI) / 180

  const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))

  return R * c
}

export default function TurnByTurnPanel({
  steps,
  currentIndex,
  userLocation,
}: {
  steps: Step[]
  currentIndex: number
  userLocation?: [number, number]
}) {
  const [expanded, setExpanded] = useState(false)

  const nextStep = useMemo(() => steps[currentIndex] || steps[0], [steps, currentIndex])
  const upcoming = useMemo(() => steps.slice(currentIndex + 1, currentIndex + 4), [steps, currentIndex])
  
  // Calculate real-time distance to the next maneuver
  const distanceToNextStep = useMemo(() => {
    if (!userLocation || !nextStep?.maneuver?.location) return nextStep?.distance || 0
    return calculateDistance(userLocation, nextStep.maneuver.location)
  }, [userLocation, nextStep])

  return (
    <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 w-[90%] max-w-md">
      {/* Compact Card */}
      {!expanded ? (
        <div className="bg-white rounded-2xl shadow-2xl p-4 active:shadow-xl transition-shadow" onClick={() => setExpanded(true)}>
          <div className="flex items-start gap-3">
            {/* Maneuver Icon */}
            <div className="w-12 h-12 rounded-full bg-blue-500 flex items-center justify-center flex-shrink-0">
              <svg className="w-7 h-7 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 19V5M5 12l7-7 7 7"/>
              </svg>
            </div>
            
            {/* Instruction */}
            <div className="flex-1 min-w-0">
              <p className="text-sm text-gray-500 font-medium">Then</p>
              <p className="text-base font-bold text-gray-900 line-clamp-2">{nextStep?.instruction || 'Continue straight'}</p>
              <p className="text-sm text-gray-600 mt-1">
                in {distanceToNextStep < 1000 ? `${Math.round(distanceToNextStep)}m` : `${(distanceToNextStep / 1000).toFixed(1)}km`}
              </p>
            </div>

            {/* Arrow */}
            <svg className="w-5 h-5 text-gray-400 flex-shrink-0 mt-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </div>
        </div>
      ) : (
        /* Expanded List */
        <div className="bg-white rounded-3xl shadow-2xl overflow-hidden max-h-[70vh] flex flex-col">
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 bg-gray-50">
            <h3 className="text-lg font-bold text-gray-900">Directions</h3>
            <button
              onClick={(e) => {
                e.stopPropagation()
                setExpanded(false)
              }}
              className="w-9 h-9 rounded-full bg-white hover:bg-gray-100 active:bg-gray-200 flex items-center justify-center transition-colors shadow-sm"
            >
              <svg className="w-5 h-5 text-gray-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Steps List */}
          <div className="flex-1 overflow-y-auto overscroll-contain">
            {steps.map((s, i) => (
              <div
                key={i}
                className={`flex items-start gap-3 px-5 py-4 border-b border-gray-50 ${
                  i === currentIndex ? 'bg-blue-50' : ''
                }`}
              >
                <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${
                  i === currentIndex ? 'bg-blue-500' : 'bg-gray-200'
                }`}>
                  <span className={`text-sm font-bold ${i === currentIndex ? 'text-white' : 'text-gray-600'}`}>
                    {i + 1}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className={`text-base font-semibold ${i === currentIndex ? 'text-gray-900' : 'text-gray-700'}`}>
                    {s.instruction || 'Continue'}
                  </p>
                  <p className="text-sm text-gray-500 mt-1">
                    {s.distance ? (s.distance < 1000 ? `${Math.round(s.distance)}m` : `${(s.distance / 1000).toFixed(1)}km`) : ''} 
                    {s.duration ? ` • ${Math.round(s.duration / 60)} min` : ''}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

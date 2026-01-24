'use client'

import React, { useMemo, useState } from 'react'

type Step = {
  instruction: string
  distance: number
  duration: number
  maneuver: { location: [number, number]; type?: string; modifier?: string }
}

export default function TurnByTurnPanel({
  steps,
  currentIndex,
}: {
  steps: Step[]
  currentIndex: number
}) {
  const [expanded, setExpanded] = useState(false)

  const nextStep = useMemo(() => steps[currentIndex] || steps[0], [steps, currentIndex])
  const upcoming = useMemo(() => steps.slice(currentIndex + 1, currentIndex + 4), [steps, currentIndex])

  return (
    <div className="absolute bottom-24 left-4 z-30 w-80 bg-card border border-border rounded-lg shadow-xl">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border">
        <div>
          <p className="text-xs text-muted-foreground">Next</p>
          <p className="text-sm font-medium truncate">{nextStep?.instruction || 'Continue'}</p>
        </div>
        <button
          onClick={() => setExpanded((e) => !e)}
          className="text-xs px-2 py-1 rounded bg-secondary text-secondary-foreground hover:bg-secondary/90"
        >
          {expanded ? 'Hide' : 'Steps'}
        </button>
      </div>

      {/* Upcoming mini list */}
      {!expanded && (
        <div className="px-3 py-2 space-y-1">
          {upcoming.map((s, i) => (
            <div key={i} className="text-xs text-muted-foreground truncate">• {s.instruction}</div>
          ))}
        </div>
      )}

      {/* Full list */}
      {expanded && (
        <div className="max-h-56 overflow-y-auto px-3 py-2">
          {steps.map((s, i) => (
            <div
              key={i}
              className={`flex items-start gap-2 py-2 ${i === currentIndex ? 'bg-secondary rounded px-2' : ''}`}
            >
              <div className={`mt-1 h-2 w-2 rounded-full ${i === currentIndex ? 'bg-primary' : 'bg-border'}`} />
              <div className="flex-1">
                <p className="text-sm font-medium">{s.instruction || 'Continue'}</p>
                <p className="text-xs text-muted-foreground">
                  {(s.distance / 1000).toFixed(1)} km • {Math.round(s.duration / 60)} min
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

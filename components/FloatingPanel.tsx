'use client'

export default function FloatingPanel() {
  return (
    <div className="absolute bottom-4 left-4 right-4 max-w-md bg-card text-card-foreground rounded-lg shadow-lg p-4 border border-border">
      <div className="flex flex-col gap-2">
        <h3 className="font-semibold text-sm">Navigation Instructions</h3>
        <p className="text-xs text-muted-foreground">
          AI-powered turn-by-turn guidance coming soon
        </p>
      </div>
    </div>
  )
}

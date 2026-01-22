/**
 * Mapbox telemetry suppression
 * Prevents net::ERR_BLOCKED_BY_CLIENT errors from telemetry events
 */

// Disable Mapbox telemetry on window load
if (typeof window !== 'undefined') {
  // Prevent mapbox-gl from sending telemetry events
  ;(window as any).MAPBOX_DISABLE_TELEMETRY = true
  
  // Intercept Mapbox's sku token tracking
  if ('mapboxgl' in window) {
    const originalFetch = window.fetch
    window.fetch = function(...args: any[]) {
      const url = args[0]
      // Block telemetry events to events.mapbox.com
      if (typeof url === 'string' && url.includes('events.mapbox.com')) {
        console.debug('[v0] Blocked Mapbox telemetry event')
        return Promise.resolve(new Response('OK', { status: 200 }))
      }
      return originalFetch.apply(this, args)
    }
  }
}

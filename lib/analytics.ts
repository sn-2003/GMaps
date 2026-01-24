type EventProps = Record<string, any>

export function trackEvent(name: string, props: EventProps = {}): void {
  try {
    // Console log for local dev visibility
    // In production, optionally send to an endpoint via beacon
    const payload = { name, props, ts: Date.now() }
    // eslint-disable-next-line no-console
    console.log('[analytics]', payload)

    const endpoint = process.env.NEXT_PUBLIC_ANALYTICS_ENDPOINT
    if (endpoint && typeof window !== 'undefined') {
      const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' })
      navigator.sendBeacon(endpoint, blob)
    }
  } catch {}
}

'use client'

import { useState, useRef, useEffect } from 'react'
import { Search, MapPin, AlertCircle, Loader } from 'lucide-react'
import { hybridSearch } from '@/lib/location-google'

interface Destination {
  name: string
  coords: [number, number]
  placeId?: string
}

interface DestinationSelectorProps {
  onDestinationSelect: (dest: Destination) => void
  onNearbySearch?: (query: string, results: any[]) => void // Callback for nearby search results
  isLoading?: boolean
  userLocation?: [number, number]
}

export default function DestinationSelector({
  onDestinationSelect,
  onNearbySearch,
  isLoading,
  userLocation,
}: DestinationSelectorProps) {
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState<Destination[]>([])
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [isSearching, setIsSearching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || ''

  useEffect(() => {
    // Debounced search
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current)
    }

    if (query.length < 2) {
      setSuggestions([])
      setShowSuggestions(false)
      setError(null)
      return
    }

    setIsSearching(true)
    searchTimeoutRef.current = setTimeout(async () => {
      try {
        // Check if it's a "near me" query
        const isNearbyQuery = /near me|nearby|around me|close to me/i.test(query)
        
        if (isNearbyQuery && userLocation && onNearbySearch) {
          // Extract the search term (remove "near me" part)
          const searchTerm = query
            .replace(/near me|nearby|around me|close to me/gi, '')
            .trim()
          
          console.log('[DestinationSelector] Nearby search:', searchTerm, 'at', userLocation)
          
          // Call nearby search API
          const response = await fetch(
            `/api/places-nearby?query=${encodeURIComponent(searchTerm || 'places')}&lat=${userLocation[1]}&lng=${userLocation[0]}&radius=5000`
          )
          const data = await response.json()
          
          if (response.ok && data.results) {
            console.log('[DestinationSelector] Found', data.results.length, 'nearby places')
            onNearbySearch(searchTerm || query, data.results)
            setQuery('') // Clear search
            setShowSuggestions(false)
            setError(null)
          } else {
            setError(data.error || 'No results found')
            setSuggestions([])
          }
        } else {
          // Regular single destination search
          const results = await hybridSearch(query, apiKey, userLocation)
          setSuggestions(results)
          setShowSuggestions(true)
          setError(null)
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Search failed')
        setSuggestions([])
      } finally {
        setIsSearching(false)
      }
    }, 500)

    return () => {
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current)
      }
    }
  }, [query, userLocation, apiKey])

  const handleSelectDestination = (dest: Destination) => {
    onDestinationSelect(dest)
    setQuery('')
    setSuggestions([])
    setShowSuggestions(false)
    setError(null)
  }

  return (
    <div className="relative w-full">
      <div className="flex items-center gap-2 px-3 py-2 bg-background border border-input rounded-lg focus-within:ring-2 focus-within:ring-primary">
        <Search size={18} className="text-muted-foreground" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => query.length >= 2 && setShowSuggestions(true)}
          placeholder="Search for a destination..."
          className="flex-1 bg-transparent outline-none text-foreground placeholder-muted-foreground text-sm"
          disabled={isLoading}
        />
        {isSearching && <Loader size={18} className="text-primary animate-spin" />}
      </div>

      {/* Error message */}
      {error && (
        <div className="absolute top-full left-0 right-0 mt-1 flex items-center gap-2 px-3 py-2 bg-destructive/10 text-destructive text-sm rounded-lg border border-destructive/20">
          <AlertCircle size={16} />
          {error}
        </div>
      )}

      {/* Suggestions dropdown */}
      {showSuggestions && suggestions.length > 0 && (
        <div className="absolute top-full left-0 right-0 mt-1 z-50 bg-card border border-border rounded-lg shadow-lg overflow-y-auto max-h-80">
          {suggestions.map((dest, index) => (
            <button
              key={index}
              onClick={() => handleSelectDestination(dest)}
              className="w-full flex items-center gap-3 px-3 py-2 hover:bg-secondary text-left transition-colors border-b border-border last:border-b-0"
              disabled={isLoading}
            >
              <MapPin size={16} className="text-primary flex-shrink-0" />
              <span className="text-sm text-foreground truncate">{dest.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

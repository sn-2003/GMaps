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
      <div className="flex items-center gap-3 px-4 py-3 bg-white rounded-full shadow-md">
        <Search size={20} className="text-gray-500 flex-shrink-0" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => query.length >= 2 && setShowSuggestions(true)}
          placeholder="Search here"
          className="flex-1 bg-transparent outline-none text-gray-900 placeholder-gray-400 text-base"
          disabled={isLoading}
        />
        {isSearching && <Loader size={20} className="text-blue-500 animate-spin flex-shrink-0" />}
      </div>

      {/* Error message */}
      {error && (
        <div className="absolute top-full left-0 right-0 mt-2 flex items-center gap-2 px-4 py-3 bg-red-50 text-red-600 text-sm rounded-lg border border-red-200 shadow-md">
          <AlertCircle size={16} />
          {error}
        </div>
      )}

      {/* Suggestions dropdown */}
      {showSuggestions && suggestions.length > 0 && (
        <div className="absolute top-full left-0 right-0 mt-2 z-50 bg-white rounded-2xl shadow-2xl overflow-hidden max-h-96">
          <div className="overflow-y-auto max-h-96">
            {suggestions.map((dest, index) => (
              <button
                key={index}
                onClick={() => handleSelectDestination(dest)}
                className="w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-50 active:bg-gray-100 text-left transition-colors border-b border-gray-100 last:border-b-0"
                disabled={isLoading}
              >
                <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0">
                  <MapPin size={20} className="text-blue-500" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{dest.name}</p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

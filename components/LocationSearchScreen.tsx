'use client'

import { useState, useEffect, useRef } from 'react'
import { ArrowLeft, Search, MapPin, Navigation, Clock } from 'lucide-react'

interface SearchResult {
  place_id: string
  name: string
  formatted_address: string
  geometry: {
    location: {
      lat: number
      lng: number
    }
  }
}

interface LocationSearchScreenProps {
  type: 'origin' | 'destination'
  currentValue: string
  userLocation?: [number, number]
  onSelect: (location: { name: string; coords: [number, number] }) => void
  onBack: () => void
}

export default function LocationSearchScreen({
  type,
  currentValue,
  userLocation,
  onSelect,
  onBack,
}: LocationSearchScreenProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    // Auto-focus input when screen opens
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!query || query.length < 2) {
      setResults([])
      return
    }

    const searchTimeout = setTimeout(async () => {
      setIsSearching(true)
      try {
        const lat = userLocation?.[1] || 0
        const lng = userLocation?.[0] || 0
        const response = await fetch(
          `/api/places-search?query=${encodeURIComponent(query)}&lat=${lat}&lng=${lng}`
        )
        const data = await response.json()
        if (data.results) {
          setResults(data.results)
        }
      } catch (error) {
        console.error('Search error:', error)
      } finally {
        setIsSearching(false)
      }
    }, 300)

    return () => clearTimeout(searchTimeout)
  }, [query, userLocation])

  const handleSelectResult = (result: SearchResult) => {
    onSelect({
      name: result.name,
      coords: [result.geometry.location.lng, result.geometry.location.lat],
    })
  }

  const handleUseCurrentLocation = () => {
    if (userLocation) {
      onSelect({
        name: 'Your location',
        coords: userLocation,
      })
    }
  }

  return (
    <div className="absolute inset-0 z-[60] bg-white flex flex-col">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-100">
        <button
          onClick={onBack}
          className="w-10 h-10 rounded-full hover:bg-gray-100 active:bg-gray-200 flex items-center justify-center transition-colors"
          aria-label="Back"
        >
          <ArrowLeft size={20} className="text-gray-700" />
        </button>
        
        <div className="flex-1 relative">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search for ${type === 'origin' ? 'starting point' : 'destination'}...`}
            className="w-full pl-10 pr-4 py-2.5 bg-gray-50 rounded-full text-sm focus:outline-none focus:bg-gray-100 transition-colors"
          />
        </div>
      </div>

      {/* Current value */}
      {currentValue && !query && (
        <div className="px-4 py-2 border-b border-gray-50">
          <div className="text-xs text-gray-500 mb-1">Current {type}</div>
          <div className="text-sm font-medium text-gray-900">{currentValue}</div>
        </div>
      )}

      {/* Quick actions */}
      {!query && type === 'origin' && (
        <div className="border-b border-gray-100">
          <button
            onClick={handleUseCurrentLocation}
            className="w-full flex items-center gap-3 px-4 py-4 hover:bg-gray-50 active:bg-gray-100 transition-colors"
          >
            <div className="w-10 h-10 rounded-full bg-blue-50 flex items-center justify-center">
              <Navigation size={20} className="text-blue-600" />
            </div>
            <div className="flex-1 text-left">
              <div className="text-sm font-medium text-gray-900">Use current location</div>
              <div className="text-xs text-gray-500">Your location</div>
            </div>
          </button>
        </div>
      )}

      {/* Search Results */}
      <div className="flex-1 overflow-y-auto">
        {isSearching && (
          <div className="flex items-center justify-center py-8">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
          </div>
        )}

        {!isSearching && results.length > 0 && (
          <div>
            {results.map((result) => (
              <button
                key={result.place_id}
                onClick={() => handleSelectResult(result)}
                className="w-full flex items-start gap-3 px-4 py-4 hover:bg-gray-50 active:bg-gray-100 transition-colors border-b border-gray-50"
              >
                <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0">
                  <MapPin size={20} className="text-gray-600" />
                </div>
                <div className="flex-1 text-left min-w-0">
                  <div className="text-sm font-medium text-gray-900 truncate">
                    {result.name}
                  </div>
                  {result.formatted_address && (
                    <div className="text-xs text-gray-500 mt-0.5 truncate">
                      {result.formatted_address}
                    </div>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}

        {!isSearching && query && results.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
            <MapPin size={48} className="text-gray-300 mb-3" />
            <div className="text-sm font-medium text-gray-900 mb-1">No results found</div>
            <div className="text-xs text-gray-500">Try a different search term</div>
          </div>
        )}

        {!query && results.length === 0 && (
          <div className="px-4 py-8">
            <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
              {type === 'origin' ? 'Recent starting points' : 'Recent destinations'}
            </div>
            <div className="text-sm text-gray-400 text-center py-8">
              Start typing to search
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

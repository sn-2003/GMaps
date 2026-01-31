'use client'

import { useState } from 'react'
import { MapPin, Star, DollarSign, X, Navigation } from 'lucide-react'
import { Button } from './ui/button'

interface SearchResult {
  placeId: string
  name: string
  coords: [number, number]
  address?: string
  rating?: number
  userRatingsTotal?: number
  priceLevel?: number
  isOpen?: boolean
  distance?: number // meters
  photos?: Array<{ reference: string; width: number; height: number }>
}

interface SearchResultsListProps {
  results: SearchResult[]
  onResultClick: (result: SearchResult) => void
  onNavigate: (result: SearchResult) => void
  onClose: () => void
  selectedPlaceId?: string
}

export default function SearchResultsList({
  results,
  onResultClick,
  onNavigate,
  onClose,
  selectedPlaceId,
}: SearchResultsListProps) {
  if (results.length === 0) return null

  const getPriceLevel = (level?: number) => {
    if (!level) return null
    return '₹'.repeat(level)
  }

  const getPhotoUrl = (photoRef: string) => {
    const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
    return `https://maps.googleapis.com/maps/api/place/photo?maxwidth=120&photo_reference=${photoRef}&key=${apiKey}`
  }

  const formatDistance = (meters?: number) => {
    if (!meters) return null
    if (meters < 1000) return `${Math.round(meters)}m`
    return `${(meters / 1000).toFixed(1)}km`
  }

  return (
    <div className="absolute left-4 top-20 z-10 w-96 max-h-[calc(100vh-10rem)] overflow-hidden bg-background border border-border rounded-lg shadow-lg flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-border">
        <div>
          <h3 className="font-semibold text-lg">Search Results</h3>
          <p className="text-sm text-muted-foreground">{results.length} places found</p>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose}>
          <X size={20} />
        </Button>
      </div>

      {/* Results List */}
      <div className="flex-1 overflow-y-auto">
        {results.map((result) => (
          <div
            key={result.placeId}
            className={`p-4 border-b border-border cursor-pointer transition-colors hover:bg-accent ${
              selectedPlaceId === result.placeId ? 'bg-accent' : ''
            }`}
            onClick={() => onResultClick(result)}
          >
            <div className="flex gap-3">
              {/* Photo */}
              {result.photos && result.photos.length > 0 ? (
                <img
                  src={getPhotoUrl(result.photos[0].reference)}
                  alt={result.name}
                  className="w-20 h-20 object-cover rounded-lg flex-shrink-0"
                />
              ) : (
                <div className="w-20 h-20 bg-muted rounded-lg flex items-center justify-center flex-shrink-0">
                  <MapPin size={24} className="text-muted-foreground" />
                </div>
              )}

              {/* Info */}
              <div className="flex-1 min-w-0">
                <h4 className="font-medium text-sm truncate">{result.name}</h4>
                
                {/* Rating & Price */}
                <div className="flex items-center gap-2 mt-1">
                  {result.rating && (
                    <div className="flex items-center gap-1 text-xs">
                      <Star size={12} className="fill-yellow-400 text-yellow-400" />
                      <span className="font-medium">{result.rating.toFixed(1)}</span>
                      {result.userRatingsTotal && (
                        <span className="text-muted-foreground">({result.userRatingsTotal})</span>
                      )}
                    </div>
                  )}
                  {result.priceLevel && (
                    <div className="flex items-center text-xs text-muted-foreground">
                      {getPriceLevel(result.priceLevel)}
                    </div>
                  )}
                  {result.isOpen !== undefined && (
                    <span className={`text-xs ${result.isOpen ? 'text-green-600' : 'text-red-600'}`}>
                      {result.isOpen ? 'Open' : 'Closed'}
                    </span>
                  )}
                </div>

                {/* Address */}
                {result.address && (
                  <p className="text-xs text-muted-foreground mt-1 truncate">{result.address}</p>
                )}

                {/* Distance */}
                {result.distance && (
                  <div className="flex items-center gap-1 mt-1 text-xs text-muted-foreground">
                    <MapPin size={10} />
                    <span>{formatDistance(result.distance)} away</span>
                  </div>
                )}
              </div>
            </div>

            {/* Navigate Button */}
            <Button
              size="sm"
              className="w-full mt-3"
              onClick={(e) => {
                e.stopPropagation()
                onNavigate(result)
              }}
            >
              <Navigation size={14} className="mr-1" />
              Navigate
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}

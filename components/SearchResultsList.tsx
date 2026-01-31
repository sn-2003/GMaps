'use client'

import { useState } from 'react'
import { MapPin, Star, DollarSign, X, Navigation, ChevronDown, ChevronUp } from 'lucide-react'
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
  const [isExpanded, setIsExpanded] = useState(true)
  const [touchStart, setTouchStart] = useState(0)
  const [touchEnd, setTouchEnd] = useState(0)
  
  if (results.length === 0) return null

  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStart(e.touches[0].clientY)
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    setTouchEnd(e.touches[0].clientY)
  }

  const handleTouchEnd = () => {
    if (touchStart === 0) return
    
    const swipeDistance = touchStart - touchEnd
    const minSwipeDistance = 50 // minimum distance for a swipe
    
    if (Math.abs(swipeDistance) > minSwipeDistance) {
      if (swipeDistance > 0) {
        // Swiped up - expand
        setIsExpanded(true)
      } else {
        // Swiped down - collapse
        setIsExpanded(false)
      }
    }
    
    setTouchStart(0)
    setTouchEnd(0)
  }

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
    <div className={`absolute bottom-0 left-0 right-0 z-40 bg-white rounded-t-3xl shadow-2xl flex flex-col transition-all duration-300 ${
      isExpanded ? 'max-h-[70vh]' : 'max-h-20'
    }`}>
      {/* Drag handle - swipeable area */}
      <div 
        className="flex justify-center pt-2 pb-1 cursor-pointer active:bg-gray-50"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <div className="w-12 h-1.5 bg-gray-300 rounded-full" />
      </div>

      {/* Header */}
      <div 
        className="flex items-center justify-between px-5 py-3 border-b border-gray-100"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <div className="flex items-center gap-3">
          <button
            onClick={() => setIsExpanded(!isExpanded)}
            className="p-1 hover:bg-gray-100 rounded transition-colors"
            aria-label={isExpanded ? 'Collapse list' : 'Expand list'}
          >
            {isExpanded ? <ChevronDown size={20} /> : <ChevronUp size={20} />}
          </button>
          <div>
            <h3 className="font-semibold text-lg text-gray-900">Places</h3>
            <p className="text-sm text-gray-500">{results.length} found</p>
          </div>
        </div>
        <button 
          onClick={onClose}
          className="w-9 h-9 rounded-full bg-gray-100 hover:bg-gray-200 active:bg-gray-300 flex items-center justify-center transition-colors"
        >
          <X size={20} className="text-gray-700" />
        </button>
      </div>

      {/* Results List */}
      {isExpanded && (
        <div className="flex-1 overflow-y-auto overscroll-contain">{results.map((result) => (
          <div
            key={result.placeId}
            className={`px-5 py-4 border-b border-gray-50 active:bg-gray-50 transition-colors ${
              selectedPlaceId === result.placeId ? 'bg-blue-50' : ''
            }`}
            onClick={() => onResultClick(result)}
          >
            <div className="flex gap-3">
              {/* Photo */}
              {result.photos && result.photos.length > 0 ? (
                <img
                  src={getPhotoUrl(result.photos[0].reference)}
                  alt={result.name}
                  className="w-20 h-20 object-cover rounded-xl flex-shrink-0"
                />
              ) : (
                <div className="w-20 h-20 bg-gray-100 rounded-xl flex items-center justify-center flex-shrink-0">
                  <MapPin size={24} className="text-gray-400" />
                </div>
              )}

              {/* Info */}
              <div className="flex-1 min-w-0">
                <h4 className="font-semibold text-base text-gray-900 truncate">{result.name}</h4>
                
                {/* Rating & Price */}
                <div className="flex items-center gap-2 mt-1">
                  {result.rating && (
                    <div className="flex items-center gap-1">
                      <Star size={14} className="fill-yellow-400 text-yellow-400" />
                      <span className="text-sm font-medium text-gray-700">{result.rating.toFixed(1)}</span>
                      {result.userRatingsTotal && (
                        <span className="text-xs text-gray-500">({result.userRatingsTotal})</span>
                      )}
                    </div>
                  )}
                  
                  {result.priceLevel && (
                    <span className="text-sm text-gray-600">{getPriceLevel(result.priceLevel)}</span>
                  )}
                  
                  {result.isOpen !== undefined && (
                    <span className={`text-xs font-medium ${result.isOpen ? 'text-green-600' : 'text-red-600'}`}>
                      {result.isOpen ? '• Open' : '• Closed'}
                    </span>
                  )}
                </div>

                {/* Distance */}
                {result.distance && (
                  <p className="text-sm text-gray-500 mt-1">{formatDistance(result.distance)}</p>
                )}

                {/* Navigate button */}
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    onNavigate(result)
                  }}
                  className="mt-2 px-3 py-1.5 bg-blue-500 hover:bg-blue-600 active:bg-blue-700 text-white text-sm font-medium rounded-full flex items-center gap-1.5 transition-colors"
                >
                  <Navigation size={14} />
                  Directions
                </button>
              </div>
            </div>
          </div>
        ))}
        </div>
      )}
    </div>
  )
}

'use client'

import { useState, useEffect } from 'react'
import { X, Navigation, MapPin, Star, Clock, Phone, Globe, DollarSign, ChevronDown, ChevronUp } from 'lucide-react'

interface PlaceDetails {
  name: string
  coords: [number, number]
  placeId?: string
  rating?: number
  userRatingsTotal?: number
  priceLevel?: number
  openNow?: boolean
  openingHours?: {
    openNow: boolean
    periods?: any[]
    weekdayText?: string[]
  }
  formattedAddress?: string
  phoneNumber?: string
  website?: string
  photos?: string[]
  types?: string[]
}

interface PlaceDetailsPanelProps {
  place: PlaceDetails | null
  onClose: () => void
  onNavigate: (dest: { name: string; coords: [number, number] }) => void
}

export default function PlaceDetailsPanel({ place, onClose, onNavigate }: PlaceDetailsPanelProps) {
  const [placeDetails, setPlaceDetails] = useState<PlaceDetails | null>(place)
  const [isLoading, setIsLoading] = useState(false)
  const [isExpanded, setIsExpanded] = useState(true)
  const [touchStart, setTouchStart] = useState(0)
  const [touchEnd, setTouchEnd] = useState(0)

  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStart(e.touches[0].clientY)
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    setTouchEnd(e.touches[0].clientY)
  }

  const handleTouchEnd = () => {
    if (touchStart === 0) return
    
    const swipeDistance = touchStart - touchEnd
    const minSwipeDistance = 50
    
    if (Math.abs(swipeDistance) > minSwipeDistance) {
      if (swipeDistance > 0) {
        setIsExpanded(true)
      } else {
        setIsExpanded(false)
      }
    }
    
    setTouchStart(0)
    setTouchEnd(0)
  }

  useEffect(() => {
    if (place?.placeId) {
      fetchPlaceDetails(place.placeId)
    } else {
      setPlaceDetails(place)
    }
  }, [place])

  const fetchPlaceDetails = async (placeId: string) => {
    setIsLoading(true)
    try {
      // Use API route to avoid CORS issues
      const response = await fetch(`/api/place-details?place_id=${placeId}`)
      const data = await response.json()
      
      if (response.ok && data) {
        const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
        setPlaceDetails({
          ...place!,
          formattedAddress: data.formatted_address,
          phoneNumber: data.formatted_phone_number,
          website: data.website,
          photos: data.photos?.slice(0, 3).map((p: any) => 
            `https://maps.googleapis.com/maps/api/place/photo?maxwidth=400&photo_reference=${p.photo_reference}&key=${apiKey}`
          ),
        })
      } else {
        console.error('[PlaceDetailsPanel] Error response:', data.error)
      }
    } catch (error) {
      console.error('[PlaceDetailsPanel] Error fetching details:', error)
    } finally {
      setIsLoading(false)
    }
  }

  if (!placeDetails) return null

  const priceLabels = ['Free', 'Budget-friendly', 'Moderate', 'Upscale', 'Luxury']

  return (
    <div className={`absolute bottom-0 left-0 right-0 z-50 bg-white rounded-t-3xl shadow-2xl flex flex-col transition-all duration-300 ${
      isExpanded ? 'max-h-[85vh]' : 'max-h-28'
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

      {/* Collapsed view - compact info */}
      {!isExpanded && (
        <div 
          className="px-5 py-3 flex items-center justify-between gap-3"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-bold text-gray-900 truncate">{placeDetails.name}</h2>
            <div className="flex items-center gap-2 mt-1">
              {placeDetails.rating && (
                <div className="flex items-center gap-1">
                  <Star size={14} className="fill-yellow-400 text-yellow-400" />
                  <span className="text-sm font-medium text-gray-700">{placeDetails.rating}</span>
                </div>
              )}
              {placeDetails.priceLevel && (
                <span className="text-sm text-gray-600">{'₹'.repeat(placeDetails.priceLevel)}</span>
              )}
              {placeDetails.openNow !== undefined && (
                <span className={`text-xs font-medium ${placeDetails.openNow ? 'text-green-600' : 'text-red-600'}`}>
                  • {placeDetails.openNow ? 'Open' : 'Closed'}
                </span>
              )}
            </div>
          </div>
          <button
            onClick={() => onNavigate({ name: placeDetails.name, coords: placeDetails.coords })}
            className="flex items-center gap-1.5 px-4 py-2 bg-blue-500 text-white text-sm font-medium rounded-full hover:bg-blue-600 active:bg-blue-700 transition-colors flex-shrink-0"
          >
            <Navigation size={16} />
            Go
          </button>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 active:bg-gray-300 flex items-center justify-center transition-colors flex-shrink-0"
            aria-label="Close"
          >
            <X size={18} className="text-gray-700" />
          </button>
        </div>
      )}

      {/* Expanded view - full details */}
      {isExpanded && (
        <>
          {/* Header */}
          <div 
            className="flex items-start justify-between px-5 py-3 border-b border-gray-100"
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
          >
            <div className="flex items-start gap-2 flex-1 pr-2">
              <button
                onClick={() => setIsExpanded(!isExpanded)}
                className="p-1 hover:bg-gray-100 rounded transition-colors mt-0.5"
                aria-label={isExpanded ? 'Collapse details' : 'Expand details'}
              >
                {isExpanded ? <ChevronDown size={20} /> : <ChevronUp size={20} />}
              </button>
              <div className="flex-1">
                <h2 className="text-xl font-bold text-gray-900">{placeDetails.name}</h2>
                {placeDetails.formattedAddress && (
                  <p className="text-sm text-gray-500 mt-1">{placeDetails.formattedAddress}</p>
                )}
              </div>
            </div>
            <button
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-gray-100 hover:bg-gray-200 active:bg-gray-300 flex items-center justify-center transition-colors flex-shrink-0"
              aria-label="Close"
            >
              <X size={20} className="text-gray-700" />
            </button>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto overscroll-contain">
        {/* Photos */}
        {placeDetails.photos && placeDetails.photos.length > 0 && (
          <div className="flex gap-2 p-4 overflow-x-auto">
            {placeDetails.photos.map((photo, i) => (
              <img
                key={i}
                src={photo}
                alt={`${placeDetails.name} photo ${i + 1}`}
                className="h-32 w-44 object-cover rounded-xl flex-shrink-0"
              />
            ))}
          </div>
        )}

        {/* Info */}
        <div className="px-5 pb-4 space-y-4">
          {/* Rating */}
          {placeDetails.rating && (
            <div className="flex items-center gap-2">
              <Star size={20} className="text-yellow-400 fill-yellow-400" />
              <span className="font-bold text-lg">{placeDetails.rating}</span>
              <span className="text-sm text-gray-500">
                ({placeDetails.userRatingsTotal || 0} reviews)
              </span>
            </div>
          )}

          {/* Price Level */}
          {placeDetails.priceLevel && (
            <div className="flex items-center gap-2">
              <DollarSign size={20} className="text-green-600" />
              <span className="text-sm text-gray-700">
                {'₹'.repeat(placeDetails.priceLevel)} • {priceLabels[placeDetails.priceLevel]}
              </span>
            </div>
          )}

          {/* Open/Closed */}
          {placeDetails.openNow !== undefined && (
            <div className="flex items-center gap-2">
              <Clock size={20} className={placeDetails.openNow ? 'text-green-600' : 'text-red-600'} />
              <span className={`text-sm font-semibold ${placeDetails.openNow ? 'text-green-600' : 'text-red-600'}`}>
                {placeDetails.openNow ? 'Open now' : 'Closed'}
              </span>
            </div>
          )}

          {/* Opening Hours */}
          {placeDetails.openingHours?.weekdayText && (
            <div className="mt-2">
              <p className="text-sm font-semibold text-gray-900 mb-2">Hours:</p>
              <div className="text-sm text-gray-600 space-y-1">
                {placeDetails.openingHours.weekdayText.map((day, i) => (
                  <div key={i}>{day}</div>
                ))}
              </div>
            </div>
          )}

          {/* Phone */}
          {placeDetails.phoneNumber && (
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-blue-50 flex items-center justify-center flex-shrink-0">
                <Phone size={20} className="text-blue-600" />
              </div>
              <a href={`tel:${placeDetails.phoneNumber}`} className="text-sm text-blue-600 hover:underline font-medium">
                {placeDetails.phoneNumber}
              </a>
            </div>
          )}

          {/* Website */}
          {placeDetails.website && (
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-blue-50 flex items-center justify-center flex-shrink-0">
                <Globe size={20} className="text-blue-600" />
              </div>
              <a href={placeDetails.website} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-600 hover:underline font-medium truncate">
                Visit Website
              </a>
            </div>
          )}
        </div>
      </div>

          {/* Action Buttons */}
          <div className="p-4 border-t border-gray-100 bg-white sticky bottom-0">
            <button
              onClick={() => onNavigate({ name: placeDetails.name, coords: placeDetails.coords })}
              className="w-full flex items-center justify-center gap-2 px-6 py-4 bg-blue-500 text-white rounded-full hover:bg-blue-600 active:bg-blue-700 transition-colors font-semibold text-base shadow-lg"
            >
              <Navigation size={20} />
              Directions
            </button>
          </div>
        </>
      )}
    </div>
  )
}

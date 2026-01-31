'use client'

import { useState, useEffect } from 'react'
import { X, Navigation, MapPin, Star, Clock, Phone, Globe, DollarSign } from 'lucide-react'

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
    <div className="absolute top-20 left-4 w-96 max-h-[calc(100vh-120px)] bg-card border border-border rounded-lg shadow-2xl z-40 overflow-hidden flex flex-col">
      {/* Header */}
      <div className="flex items-start justify-between p-4 border-b border-border">
        <div className="flex-1 pr-2">
          <h2 className="text-lg font-bold text-foreground">{placeDetails.name}</h2>
          {placeDetails.formattedAddress && (
            <p className="text-sm text-muted-foreground mt-1">{placeDetails.formattedAddress}</p>
          )}
        </div>
        <button
          onClick={onClose}
          className="p-1 hover:bg-secondary rounded transition-colors flex-shrink-0"
          aria-label="Close"
        >
          <X size={20} />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        {/* Photos */}
        {placeDetails.photos && placeDetails.photos.length > 0 && (
          <div className="flex gap-1 p-2 overflow-x-auto">
            {placeDetails.photos.map((photo, i) => (
              <img
                key={i}
                src={photo}
                alt={`${placeDetails.name} photo ${i + 1}`}
                className="h-24 w-32 object-cover rounded flex-shrink-0"
              />
            ))}
          </div>
        )}

        {/* Info */}
        <div className="p-4 space-y-3">
          {/* Rating */}
          {placeDetails.rating && (
            <div className="flex items-center gap-2">
              <Star size={18} className="text-yellow-500 fill-yellow-500" />
              <span className="font-semibold">{placeDetails.rating}</span>
              <span className="text-sm text-muted-foreground">
                ({placeDetails.userRatingsTotal || 0} reviews)
              </span>
            </div>
          )}

          {/* Price Level */}
          {placeDetails.priceLevel && (
            <div className="flex items-center gap-2">
              <DollarSign size={18} className="text-green-600" />
              <span className="text-sm">
                {'$'.repeat(placeDetails.priceLevel)} • {priceLabels[placeDetails.priceLevel]}
              </span>
            </div>
          )}

          {/* Open/Closed */}
          {placeDetails.openNow !== undefined && (
            <div className="flex items-center gap-2">
              <Clock size={18} className={placeDetails.openNow ? 'text-green-600' : 'text-red-600'} />
              <span className={`text-sm font-medium ${placeDetails.openNow ? 'text-green-600' : 'text-red-600'}`}>
                {placeDetails.openNow ? 'Open now' : 'Closed'}
              </span>
            </div>
          )}

          {/* Opening Hours */}
          {placeDetails.openingHours?.weekdayText && (
            <div className="mt-2">
              <p className="text-sm font-medium mb-1">Hours:</p>
              <div className="text-xs text-muted-foreground space-y-0.5">
                {placeDetails.openingHours.weekdayText.map((day, i) => (
                  <div key={i}>{day}</div>
                ))}
              </div>
            </div>
          )}

          {/* Phone */}
          {placeDetails.phoneNumber && (
            <div className="flex items-center gap-2">
              <Phone size={18} className="text-blue-600" />
              <a href={`tel:${placeDetails.phoneNumber}`} className="text-sm text-blue-600 hover:underline">
                {placeDetails.phoneNumber}
              </a>
            </div>
          )}

          {/* Website */}
          {placeDetails.website && (
            <div className="flex items-center gap-2">
              <Globe size={18} className="text-blue-600" />
              <a href={placeDetails.website} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-600 hover:underline truncate">
                Website
              </a>
            </div>
          )}
        </div>
      </div>

      {/* Action Buttons */}
      <div className="p-4 border-t border-border bg-background">
        <button
          onClick={() => onNavigate({ name: placeDetails.name, coords: placeDetails.coords })}
          className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors font-medium"
        >
          <Navigation size={18} />
          Start Navigation
        </button>
      </div>
    </div>
  )
}

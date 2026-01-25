'use client'

import { useEffect, useState, useRef } from 'react'
import MapView from '@/components/MapView-google'
import ChatPanel from '@/components/ChatPanel'
import { setDestinationCallback } from '@/components/MapView-google'

export default function Home() {
  const [isMapReady, setIsMapReady] = useState(false)
  const mapViewRef = useRef<any>(null)

  useEffect(() => {
    // Simulate map initialization
    setIsMapReady(true)
  }, [])

  const handleUserCommand = (command: string) => {
    // Intent parser is called in ChatPanel, results logged there
    // This callback is ready for future route modification logic
    console.log('[v0] User command processed:', command)
  }

  const handleDestinationSet = (destination: { name: string; coords: [number, number] }) => {
    // Call the handler from MapView-google
    console.log('[page] Destination set via AI:', destination)
    // The destination callback is wired through the setDestinationCallback
  }

  useEffect(() => {
    setDestinationCallback(handleDestinationSet)
  }, [])

  return (
    <div className="h-screen w-screen flex flex-col bg-background overflow-hidden">
      {/* Full-screen map */}
      {isMapReady && <MapView />}

      {/* Chat panel with message history and voice input */}
      <ChatPanel onUserCommand={handleUserCommand} onDestinationSet={handleDestinationSet} />
    </div>
  )
}

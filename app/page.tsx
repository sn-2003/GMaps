'use client'

import { useEffect, useState } from 'react'
import MapView from '@/components/MapView-google'
import ChatPanel from '@/components/ChatPanel'

export default function Home() {
  const [isMapReady, setIsMapReady] = useState(false)

  useEffect(() => {
    // Simulate map initialization
    setIsMapReady(true)
  }, [])

  const handleUserCommand = (command: string) => {
    // Intent parser is called in ChatPanel, results logged there
    // This callback is ready for future route modification logic
    console.log('[v0] User command processed:', command)
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-background overflow-hidden">
      {/* Full-screen map */}
      {isMapReady && <MapView />}

      {/* Chat panel with message history and voice input */}
      <ChatPanel onUserCommand={handleUserCommand} />
    </div>
  )
}

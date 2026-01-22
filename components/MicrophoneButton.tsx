'use client'

import { Mic } from 'lucide-react'

export default function MicrophoneButton() {
  return (
    <button
      className="absolute bottom-24 right-4 p-3 rounded-full bg-primary text-primary-foreground shadow-lg hover:shadow-xl transition-shadow disabled:opacity-50"
      disabled
      title="Voice guidance coming soon"
      aria-label="Microphone for voice commands"
    >
      <Mic size={24} />
    </button>
  )
}

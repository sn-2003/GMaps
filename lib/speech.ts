/**
 * Text-to-Speech utility using Web Speech API (speechSynthesis)
 * Creates a co-driver experience with voice confirmations
 */

interface SpeechOptions {
  enabled?: boolean
  rate?: number
  pitch?: number
  onEnd?: () => void // Callback when speech completes
}

let isSpeaking = false
let speechEnabled = true

/**
 * Convert text to speech using Web Speech API
 * Returns a Promise that resolves when speech completes
 */
export function speak(text: string, options: SpeechOptions = {}): Promise<void> {
  const { enabled = true, rate = 1, pitch = 1, onEnd } = options

  if (!enabled || !speechEnabled) {
    return Promise.resolve()
  }

  // Check if speechSynthesis is available
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    console.warn('[v0] Speech Synthesis API not available')
    return Promise.resolve()
  }

  return new Promise((resolve) => {
    // Cancel any ongoing speech
    window.speechSynthesis.cancel()

    const utterance = new SpeechSynthesisUtterance(text)
    utterance.rate = rate
    utterance.pitch = pitch
    utterance.volume = 1

    utterance.onstart = () => {
      isSpeaking = true
    }

    utterance.onend = () => {
      isSpeaking = false
      resolve()
      // Trigger callback after a brief pause (like Gemini does)
      if (onEnd) {
        setTimeout(onEnd, 500)
      }
    }

    utterance.onerror = (event) => {
      if (event.error === 'not-allowed') {
        console.warn('[Speech] Browser blocked speech - user interaction may be required first')
      } else {
        console.error('[v0] Speech synthesis error:', event.error)
      }
      isSpeaking = false
      resolve()
      if (onEnd) {
        setTimeout(onEnd, 500)
      }
    }

    // Speak asynchronously (non-blocking)
    window.speechSynthesis.speak(utterance)
  })
}

/**
 * Check if speech is currently playing
 */
export function isSpeakingNow(): boolean {
  return isSpeaking || (typeof window !== 'undefined' && window.speechSynthesis.speaking)
}

/**
 * Toggle speech on/off
 */
export function setSpeechEnabled(enabled: boolean): void {
  speechEnabled = enabled
  if (!enabled && typeof window !== 'undefined') {
    window.speechSynthesis.cancel()
  }
}

/**
 * Get current speech enabled state
 */
export function isSpeechEnabled(): boolean {
  return speechEnabled
}

/**
 * Stop any ongoing speech
 */
export function stopSpeech(): void {
  if (typeof window !== 'undefined') {
    window.speechSynthesis.cancel()
  }
}

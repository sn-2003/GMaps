/**
 * Proactive AI Monitoring System
 * Periodically checks navigation context and provides intelligent suggestions
 */

import { buildNavigationContext, shouldSuggestBreak, shouldWarnTraffic, NavigationContext } from '@/lib/contextBuilder'
import { RouteEngine } from '@/services/routeEngine-google'

export interface ProactiveSuggestion {
  type: 'break' | 'traffic' | 'fuel' | 'alternate_route' | 'poi_recommendation'
  priority: 'low' | 'medium' | 'high'
  message: string
  action?: () => void
}

let monitoringInterval: NodeJS.Timeout | null = null
let lastSuggestionTime = 0
let drivingStartTime: number | null = null

/**
 * Start proactive monitoring
 */
export function startProactiveMonitoring(
  routeEngine: RouteEngine | null,
  onSuggestion: (suggestion: ProactiveSuggestion) => void,
  intervalMs: number = 120000 // Check every 2 minutes
): void {
  if (monitoringInterval) {
    stopProactiveMonitoring()
  }
  
  if (!drivingStartTime) {
    drivingStartTime = Date.now()
  }
  
  console.log('[proactive] Starting intelligent monitoring system')
  
  monitoringInterval = setInterval(async () => {
    await checkAndSuggest(routeEngine, onSuggestion)
  }, intervalMs)
  
  // Also do an immediate check
  setTimeout(() => checkAndSuggest(routeEngine, onSuggestion), 5000)
}

/**
 * Stop proactive monitoring
 */
export function stopProactiveMonitoring(): void {
  if (monitoringInterval) {
    clearInterval(monitoringInterval)
    monitoringInterval = null
    drivingStartTime = null
    console.log('[proactive] Stopped monitoring')
  }
}

/**
 * Check context and make intelligent suggestions
 */
async function checkAndSuggest(
  routeEngine: RouteEngine | null,
  onSuggestion: (suggestion: ProactiveSuggestion) => void
): Promise<void> {
  try {
    // Build current context (now async with enriched data)
    const drivingTimeMinutes = drivingStartTime 
      ? Math.floor((Date.now() - drivingStartTime) / 60000)
      : 0
    
    const context = await buildNavigationContext(routeEngine, {
      drivingTimeMinutes,
    })
    
    console.log('[proactive] Checking context:', {
      drivingTime: drivingTimeMinutes,
      fatigue: context.userFatigue,
      isPeakHour: context.isPeakHour,
      eta: context.etaMinutes,
    })
    
    // Don't spam suggestions - at least 5 minutes between them
    const timeSinceLastSuggestion = Date.now() - lastSuggestionTime
    if (timeSinceLastSuggestion < 300000) {
      return
    }
    
    // Get AI-powered suggestions
    const suggestions = await getAISuggestions(context)
    
    if (suggestions.length > 0) {
      const topSuggestion = suggestions[0]
      lastSuggestionTime = Date.now()
      onSuggestion(topSuggestion)
    }
  } catch (error) {
    console.error('[proactive] Error checking context:', error)
  }
}

/**
 * Get AI-powered suggestions based on context
 */
async function getAISuggestions(context: NavigationContext): Promise<ProactiveSuggestion[]> {
  const suggestions: ProactiveSuggestion[] = []
  
  // High priority: Safety breaks
  if (shouldSuggestBreak(context)) {
    suggestions.push({
      type: 'break',
      priority: 'high',
      message: `You've been driving for ${context.drivingTimeMinutes} minutes. How about a quick break? I can find a nice café or rest stop nearby.`,
    })
  }
  
  // Medium priority: Traffic warnings
  if (shouldWarnTraffic(context)) {
    suggestions.push({
      type: 'traffic',
      priority: 'medium',
      message: `It's currently peak traffic hours${context.isWeekend ? '' : ' on a weekday'}. Traffic might be heavy ahead. Would you like me to check for alternate routes?`,
    })
  }
  
  // Low priority: Fuel suggestions (every 2 hours)
  if (context.drivingTimeMinutes && context.drivingTimeMinutes % 120 === 0 && context.drivingTimeMinutes > 0) {
    suggestions.push({
      type: 'fuel',
      priority: 'low',
      message: `You've been on the road for a while. Need to stop for fuel or refreshments?`,
    })
  }
  
  // Intelligent suggestion: Long journey with no stops
  if (context.drivingTimeMinutes && context.drivingTimeMinutes > 60 && context.etaMinutes && context.etaMinutes > 45) {
    suggestions.push({
      type: 'poi_recommendation',
      priority: 'medium',
      message: `There are some highly-rated restaurants about 10 minutes ahead. Want me to suggest some good places for a meal break?`,
    })
  }
  
  // Sort by priority
  return suggestions.sort((a, b) => {
    const priorityOrder = { high: 3, medium: 2, low: 1 }
    return priorityOrder[b.priority] - priorityOrder[a.priority]
  })
}

/**
 * Ask Gemini for intelligent suggestions
 */
export async function getGeminiProactiveSuggestion(
  context: NavigationContext
): Promise<string | null> {
  try {
    // Format context for AI
    const contextStr = JSON.stringify({
      drivingTime: context.drivingTimeMinutes,
      fatigue: context.userFatigue,
      eta: context.etaMinutes,
      timeOfDay: context.timeOfDay,
      isPeakHour: context.isPeakHour,
      preferences: context.activePreferences,
    })
    
    const response = await fetch('/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        command: `Based on current context, should I proactively suggest anything to the user? Context: ${contextStr}`,
        conversationHistory: [],
        navigationContext: context,
      }),
    })
    
    if (!response.ok) {
      throw new Error('Gemini suggestion failed')
    }
    
    const { text } = await response.json()
    
    // Only return if Gemini actually suggests something
    if (text && text.length > 20 && !text.toLowerCase().includes('no suggestion')) {
      return text
    }
    
    return null
  } catch (error) {
    console.error('[proactive] Gemini suggestion error:', error)
    return null
  }
}

/**
 * Reset driving start time (call when navigation ends)
 */
export function resetDrivingTime(): void {
  drivingStartTime = null
}

/**
 * Get current driving time in minutes
 */
export function getCurrentDrivingTime(): number {
  if (!drivingStartTime) return 0
  return Math.floor((Date.now() - drivingStartTime) / 60000)
}

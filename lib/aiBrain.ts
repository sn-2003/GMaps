/**
 * AI Brain - Autonomous Intelligence System
 * 
 * Gives the AI its own "brain" with:
 * - Contextual memory and learning
 * - Autonomous decision-making
 * - Pattern recognition from user behavior
 * - Goal-oriented planning
 * - Proactive actions (with safeguards)
 */

import { RouteEngine } from '@/services/routeEngine-google'
import { trackEvent } from './analytics'

// ============================================================================
// TYPES & INTERFACES
// ============================================================================

export interface UserContext {
  // Time context
  currentTime: Date
  dayOfWeek: string
  isWeekend: boolean
  timeOfDay: 'morning' | 'afternoon' | 'evening' | 'night'
  
  // Location context
  currentLocation: [number, number] | null
  commonLocations: Map<string, LocationMemory>
  
  // User state
  isNavigating: boolean
  currentDestination: string | null
  recentCommands: string[]
  sessionStartTime: Date
  
  // Behavioral patterns
  preferences: UserPreferences
  travelPatterns: TravelPattern[]
  routineDetected: boolean
}

export interface LocationMemory {
  name: string
  coords: [number, number]
  visitCount: number
  lastVisited: Date
  timeOfDayPattern: { morning: number; afternoon: number; evening: number; night: number }
  dayOfWeekPattern: { [key: string]: number }
  label?: 'home' | 'work' | 'frequent' | 'custom'
}

export interface UserPreferences {
  routeType: 'fastest' | 'cheapest' | 'scenic' | 'balanced'
  avoidTolls: boolean
  avoidHighways: boolean
  preferredPOITypes: string[]
  communicationStyle: 'brief' | 'detailed' | 'friendly'
  autonomyLevel: 'low' | 'medium' | 'high' // How much can AI do without asking
  learningEnabled: boolean
}

export interface TravelPattern {
  type: 'commute' | 'routine' | 'occasional'
  fromLocation: string
  toLocation: string
  frequency: number // times per week
  typicalDays: string[]
  typicalTime: string
  confidence: number // 0-1
}

export interface AIDecision {
  type: 'route_suggestion' | 'stop_suggestion' | 'warning' | 'optimization' | 'autonomous_action'
  action: string
  reasoning: string
  confidence: number // 0-1
  requiresConfirmation: boolean
  executedAt?: Date
  userResponse?: 'accepted' | 'rejected' | 'ignored'
}

export interface AIMemory {
  shortTerm: AIDecision[] // Last session
  longTerm: {
    routePreferences: Map<string, any>
    learnedPatterns: TravelPattern[]
    successfulSuggestions: number
    rejectedSuggestions: number
    userSatisfactionScore: number
  }
}

// ============================================================================
// AI BRAIN CLASS
// ============================================================================

export class AIBrain {
  private context: UserContext
  private memory: AIMemory
  private routeEngine: RouteEngine | null = null
  private thinkingInterval: NodeJS.Timeout | null = null
  private onDecision?: (decision: AIDecision) => void
  
  constructor(onDecision?: (decision: AIDecision) => void) {
    this.onDecision = onDecision
    
    // Initialize context
    this.context = this.initializeContext()
    
    // Initialize memory from localStorage
    this.memory = this.loadMemory()
    
    // Start autonomous thinking process
    this.startThinking()
    
    console.log('[AIBrain] 🧠 AI Brain initialized with autonomy level:', this.context.preferences.autonomyLevel)
  }
  
  private initializeContext(): UserContext {
    const now = new Date()
    const hour = now.getHours()
    
    let timeOfDay: 'morning' | 'afternoon' | 'evening' | 'night'
    if (hour >= 5 && hour < 12) timeOfDay = 'morning'
    else if (hour >= 12 && hour < 17) timeOfDay = 'afternoon'
    else if (hour >= 17 && hour < 21) timeOfDay = 'evening'
    else timeOfDay = 'night'
    
    return {
      currentTime: now,
      dayOfWeek: now.toLocaleDateString('en-US', { weekday: 'long' }),
      isWeekend: now.getDay() === 0 || now.getDay() === 6,
      timeOfDay,
      currentLocation: null,
      commonLocations: new Map(),
      isNavigating: false,
      currentDestination: null,
      recentCommands: [],
      sessionStartTime: now,
      preferences: this.loadPreferences(),
      travelPatterns: [],
      routineDetected: false,
    }
  }
  
  private loadPreferences(): UserPreferences {
    try {
      const stored = localStorage.getItem('ai_brain_preferences')
      if (stored) {
        return JSON.parse(stored)
      }
    } catch (e) {
      console.warn('[AIBrain] Failed to load preferences:', e)
    }
    
    // Default preferences
    return {
      routeType: 'balanced',
      avoidTolls: false,
      avoidHighways: false,
      preferredPOITypes: ['gas_station', 'restaurant', 'hospital'],
      communicationStyle: 'friendly',
      autonomyLevel: 'medium',
      learningEnabled: true,
    }
  }
  
  private savePreferences(): void {
    try {
      localStorage.setItem('ai_brain_preferences', JSON.stringify(this.context.preferences))
    } catch (e) {
      console.warn('[AIBrain] Failed to save preferences:', e)
    }
  }
  
  private loadMemory(): AIMemory {
    try {
      const stored = localStorage.getItem('ai_brain_memory')
      if (stored) {
        const parsed = JSON.parse(stored)
        // Convert Map objects
        if (parsed.longTerm?.routePreferences) {
          parsed.longTerm.routePreferences = new Map(Object.entries(parsed.longTerm.routePreferences))
        }
        return parsed
      }
    } catch (e) {
      console.warn('[AIBrain] Failed to load memory:', e)
    }
    
    return {
      shortTerm: [],
      longTerm: {
        routePreferences: new Map(),
        learnedPatterns: [],
        successfulSuggestions: 0,
        rejectedSuggestions: 0,
        userSatisfactionScore: 0.5,
      },
    }
  }
  
  private saveMemory(): void {
    try {
      const toSave = {
        ...this.memory,
        longTerm: {
          ...this.memory.longTerm,
          routePreferences: Object.fromEntries(this.memory.longTerm.routePreferences),
        },
      }
      localStorage.setItem('ai_brain_memory', JSON.stringify(toSave))
    } catch (e) {
      console.warn('[AIBrain] Failed to save memory:', e)
    }
  }
  
  // ============================================================================
  // AUTONOMOUS THINKING
  // ============================================================================
  
  private startThinking(): void {
    // Think every 15 seconds
    this.thinkingInterval = setInterval(() => {
      this.think()
    }, 15000)
    
    // Initial think
    setTimeout(() => this.think(), 2000)
  }
  
  private async think(): Promise<void> {
    try {
      // Update context
      this.updateContext()
      
      // Detect patterns
      this.detectPatterns()
      
      // Make decisions based on context
      const decisions = this.makeDecisions()
      
      // Execute autonomous decisions
      for (const decision of decisions) {
        if (this.shouldExecuteAutonomously(decision)) {
          await this.executeDecision(decision)
        } else if (decision.requiresConfirmation) {
          // Send to UI for user confirmation
          this.onDecision?.(decision)
        }
      }
    } catch (error) {
      console.error('[AIBrain] Error during thinking:', error)
    }
  }
  
  private updateContext(): void {
    const now = new Date()
    this.context.currentTime = now
    this.context.dayOfWeek = now.toLocaleDateString('en-US', { weekday: 'long' })
    this.context.isWeekend = now.getDay() === 0 || now.getDay() === 6
    
    const hour = now.getHours()
    if (hour >= 5 && hour < 12) this.context.timeOfDay = 'morning'
    else if (hour >= 12 && hour < 17) this.context.timeOfDay = 'afternoon'
    else if (hour >= 17 && hour < 21) this.context.timeOfDay = 'evening'
    else this.context.timeOfDay = 'night'
  }
  
  private detectPatterns(): void {
    // Analyze common locations for patterns
    const locations = Array.from(this.context.commonLocations.values())
    
    // Detect routine (e.g., going to same place at same time regularly)
    const routineThreshold = 5 // visited 5+ times
    const routineLocations = locations.filter(loc => loc.visitCount >= routineThreshold)
    
    this.context.routineDetected = routineLocations.length > 0
    
    // Create travel patterns
    this.context.travelPatterns = this.analyzeTravelPatterns(routineLocations)
  }
  
  private analyzeTravelPatterns(locations: LocationMemory[]): TravelPattern[] {
    const patterns: TravelPattern[] = []
    
    for (const loc of locations) {
      // Analyze time patterns
      const timePattern = loc.timeOfDayPattern
      const dominantTime = Object.entries(timePattern).reduce((a, b) => (a[1] > b[1] ? a : b))[0]
      
      // Analyze day patterns
      const dayPattern = loc.dayOfWeekPattern
      const frequentDays = Object.entries(dayPattern)
        .filter(([_, count]) => count >= 2)
        .map(([day]) => day)
      
      if (frequentDays.length > 0) {
        patterns.push({
          type: frequentDays.length >= 4 ? 'commute' : 'routine',
          fromLocation: 'current', // Simplified
          toLocation: loc.name,
          frequency: Object.values(dayPattern).reduce((sum, count) => sum + count, 0),
          typicalDays: frequentDays,
          typicalTime: dominantTime,
          confidence: Math.min(loc.visitCount / 10, 1),
        })
      }
    }
    
    return patterns
  }
  
  // ============================================================================
  // DECISION MAKING
  // ============================================================================
  
  private makeDecisions(): AIDecision[] {
    const decisions: AIDecision[] = []
    
    // Decision 1: Suggest routine destinations
    if (this.context.routineDetected && !this.context.isNavigating) {
      const routineDecision = this.suggestRoutineDestination()
      if (routineDecision) decisions.push(routineDecision)
    }
    
    // Decision 2: Optimize current route
    if (this.context.isNavigating && this.routeEngine) {
      const optimizationDecision = this.suggestRouteOptimization()
      if (optimizationDecision) decisions.push(optimizationDecision)
    }
    
    // Decision 3: Suggest stops based on patterns
    if (this.context.isNavigating) {
      const stopDecision = this.suggestStops()
      if (stopDecision) decisions.push(stopDecision)
    }
    
    // Decision 4: Learn preferences from behavior
    if (this.context.preferences.learningEnabled) {
      this.learnFromBehavior()
    }
    
    return decisions
  }
  
  private suggestRoutineDestination(): AIDecision | null {
    const { timeOfDay, dayOfWeek } = this.context
    
    // Find patterns matching current context
    const matchingPatterns = this.context.travelPatterns.filter(
      p => p.typicalTime === timeOfDay && p.typicalDays.includes(dayOfWeek)
    )
    
    if (matchingPatterns.length === 0) return null
    
    // Get highest confidence pattern
    const bestPattern = matchingPatterns.reduce((a, b) => (a.confidence > b.confidence ? a : b))
    
    if (bestPattern.confidence < 0.3) return null // Not confident enough
    
    return {
      type: 'route_suggestion',
      action: `navigate_to:${bestPattern.toLocation}`,
      reasoning: `It's ${timeOfDay} on ${dayOfWeek}. You usually go to ${bestPattern.toLocation} at this time.`,
      confidence: bestPattern.confidence,
      requiresConfirmation: this.context.preferences.autonomyLevel !== 'high',
    }
  }
  
  private suggestRouteOptimization(): AIDecision | null {
    // Check if there's a better route available
    // This would integrate with route alternatives
    return null // Placeholder
  }
  
  private suggestStops(): AIDecision | null {
    // Suggest stops based on learned patterns and current context
    // e.g., "You usually stop for coffee in the morning"
    return null // Placeholder
  }
  
  private learnFromBehavior(): void {
    // Analyze recent decisions and user responses
    const recentDecisions = this.memory.shortTerm.slice(-10)
    
    const accepted = recentDecisions.filter(d => d.userResponse === 'accepted').length
    const rejected = recentDecisions.filter(d => d.userResponse === 'rejected').length
    
    if (accepted + rejected > 0) {
      this.memory.longTerm.userSatisfactionScore = accepted / (accepted + rejected)
      
      // Adjust autonomy based on satisfaction
      if (this.memory.longTerm.userSatisfactionScore > 0.8 && this.context.preferences.autonomyLevel === 'medium') {
        console.log('[AIBrain] 🎓 Learning: User satisfaction high, considering higher autonomy')
      } else if (this.memory.longTerm.userSatisfactionScore < 0.3 && this.context.preferences.autonomyLevel === 'high') {
        console.log('[AIBrain] 🎓 Learning: User satisfaction low, reducing autonomy')
        this.context.preferences.autonomyLevel = 'medium'
        this.savePreferences()
      }
    }
  }
  
  private shouldExecuteAutonomously(decision: AIDecision): boolean {
    const { autonomyLevel } = this.context.preferences
    
    // High autonomy: execute if confidence > 0.7
    if (autonomyLevel === 'high') {
      return decision.confidence > 0.7
    }
    
    // Medium autonomy: only low-risk actions
    if (autonomyLevel === 'medium') {
      return decision.type === 'optimization' && decision.confidence > 0.8
    }
    
    // Low autonomy: never execute autonomously
    return false
  }
  
  private async executeDecision(decision: AIDecision): Promise<void> {
    console.log('[AIBrain] 🤖 Executing autonomous decision:', decision.action)
    
    decision.executedAt = new Date()
    this.memory.shortTerm.push(decision)
    
    trackEvent('ai_autonomous_action', {
      type: decision.type,
      action: decision.action,
      confidence: decision.confidence,
    })
    
    // Execute the action
    // This will be integrated with route engine and other systems
    
    this.saveMemory()
  }
  
  // ============================================================================
  // PUBLIC API
  // ============================================================================
  
  public setRouteEngine(engine: RouteEngine | null): void {
    this.routeEngine = engine
    this.context.isNavigating = engine !== null
  }
  
  public updateLocation(coords: [number, number]): void {
    this.context.currentLocation = coords
  }
  
  public recordCommand(command: string): void {
    this.context.recentCommands.push(command)
    if (this.context.recentCommands.length > 20) {
      this.context.recentCommands.shift()
    }
  }
  
  public recordLocationVisit(name: string, coords: [number, number]): void {
    const existing = this.context.commonLocations.get(name)
    
    if (existing) {
      existing.visitCount++
      existing.lastVisited = new Date()
      existing.timeOfDayPattern[this.context.timeOfDay]++
      existing.dayOfWeekPattern[this.context.dayOfWeek] = (existing.dayOfWeekPattern[this.context.dayOfWeek] || 0) + 1
    } else {
      this.context.commonLocations.set(name, {
        name,
        coords,
        visitCount: 1,
        lastVisited: new Date(),
        timeOfDayPattern: { morning: 0, afternoon: 0, evening: 0, night: 0, [this.context.timeOfDay]: 1 },
        dayOfWeekPattern: { [this.context.dayOfWeek]: 1 },
      })
    }
    
    this.saveMemory()
  }
  
  public respondToDecision(decision: AIDecision, response: 'accepted' | 'rejected' | 'ignored'): void {
    decision.userResponse = response
    
    if (response === 'accepted') {
      this.memory.longTerm.successfulSuggestions++
    } else if (response === 'rejected') {
      this.memory.longTerm.rejectedSuggestions++
    }
    
    this.saveMemory()
  }
  
  public setPreference<K extends keyof UserPreferences>(key: K, value: UserPreferences[K]): void {
    this.context.preferences[key] = value
    this.savePreferences()
    console.log(`[AIBrain] 🎯 Preference updated: ${key} = ${value}`)
  }
  
  public getContext(): UserContext {
    return this.context
  }
  
  public getMemory(): AIMemory {
    return this.memory
  }
  
  public stop(): void {
    if (this.thinkingInterval) {
      clearInterval(this.thinkingInterval)
      this.thinkingInterval = null
    }
    this.saveMemory()
    console.log('[AIBrain] 🛑 AI Brain stopped')
  }
}

// ============================================================================
// GLOBAL INSTANCE
// ============================================================================

let globalBrain: AIBrain | null = null

export function initializeAIBrain(onDecision?: (decision: AIDecision) => void): AIBrain {
  if (!globalBrain) {
    globalBrain = new AIBrain(onDecision)
  }
  return globalBrain
}

export function getAIBrain(): AIBrain | null {
  return globalBrain
}

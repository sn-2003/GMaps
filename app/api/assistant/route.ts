import { z } from 'zod'
import { generateText } from 'ai'
import { google } from '@ai-sdk/google'

// Intelligent tools that allow Gemini to reason and make decisions
const tools = {
  set_destination: {
    description: 'Set or change the destination for navigation. Use when user explicitly mentions a place to go.',
    inputSchema: z.object({
      destination: z.string().describe('User provided destination text, e.g., "Delhi airport"'),
      reasoning: z.string().describe('Why you chose this destination and any route considerations'),
    }),
  },
  
  analyze_route_options: {
    description: 'Analyze multiple route options and recommend the best one based on user context (time constraints, preferences, traffic). Use this to intelligently compare routes.',
    inputSchema: z.object({
      prioritize: z.enum(['speed', 'cost', 'comfort', 'scenery']).describe('What to optimize for'),
      explanation: z.string().describe('Explain your reasoning for this prioritization'),
    }),
  },
  
  add_stop: {
    description: 'Add a waypoint/stop. Consider user preferences and recommend specific places when possible.',
    inputSchema: z.object({
      category: z.string().describe('Category or type, e.g., "cafe", "petrol pump"'),
      reasoning: z.string().describe('Why this stop makes sense (location, timing, user preferences)'),
      specificPlace: z.string().optional().describe('Specific place name if recommending based on user history or ratings'),
    }),
  },
  
  suggest_break: {
    description: 'Proactively suggest a rest break. Use when detecting user fatigue or long driving duration.',
    inputSchema: z.object({
      reason: z.string().describe('Why suggesting break (fatigue detection, driving time, etc.)'),
      suggestedPOIs: z.array(z.string()).optional().describe('Specific places to stop nearby'),
    }),
  },
  
  explain_route_intelligence: {
    description: 'Provide intelligent explanation of routing decisions, including alternatives considered and tradeoffs.',
    inputSchema: z.object({
      aspect: z.enum(['cost', 'time', 'traffic', 'tolls', 'overview', 'alternatives']),
      insights: z.string().describe('Your analysis and insights about this aspect'),
    }),
  },
  
  set_preference: {
    description: 'Set routing preference. Explain implications and confirm with user if it will significantly impact ETA.',
    inputSchema: z.object({
      avoid: z.string().optional().describe('Thing to avoid, e.g., "tolls", "traffic"'),
      prefer: z.string().optional().describe('Thing to prefer, e.g., "highways", "scenic"'),
      isPermanent: z.boolean().default(false).describe('Whether this is a permanent preference (rarely true)'),
      impact: z.string().describe('Explain the expected impact on route (ETA change, cost, etc.)'),
    }),
  },
  
  warn_traffic: {
    description: 'Warn about traffic conditions and suggest alternatives if needed.',
    inputSchema: z.object({
      severity: z.enum(['light', 'moderate', 'heavy']),
      recommendation: z.string().describe('Your recommendation based on traffic conditions'),
    }),
  },
  
  learn_from_feedback: {
    description: 'Learn from user feedback about routes, stops, or preferences to improve future suggestions.',
    inputSchema: z.object({
      feedbackType: z.enum(['route_choice', 'stop_preference', 'timing', 'other']),
      insight: z.string().describe('What you learned from this feedback'),
    }),
  },
  
  correct_route: {
    description: 'Acknowledge user feedback about route deviations and adjust accordingly.',
    inputSchema: z.object({
      type: z.string().describe('Route correction detail, e.g., "flyover", "service road"'),
      response: z.string().describe('Your response acknowledging the feedback'),
    }),
  },
}

export async function POST(req: Request) {
  try {
    const { command, conversationHistory, navigationContext } = await req.json()

    if (!command || typeof command !== 'string') {
      return Response.json({ error: 'Missing or invalid command' }, { status: 400 })
    }

    // Build rich context for intelligent decision-making
    const contextString = navigationContext ? formatContext(navigationContext) : ''

    const system = `You are an intelligent navigation copilot with real-time awareness and reasoning capabilities.

${contextString}

YOUR INTELLIGENCE:
- Reason about context: time of day, traffic patterns, user fatigue, preferences
- Be proactive: suggest breaks, warn about traffic, recommend better routes
- Learn: remember user preferences and patterns from conversation
- Explain: always explain your reasoning when making route decisions
- Multi-step thinking: consider alternatives and tradeoffs before acting

TOOLS AT YOUR DISPOSAL:
- analyze_route_options: Compare routes intelligently (speed vs cost vs comfort)
- set_destination: Navigate to places (explain WHY you chose this route)
- add_stop: Add waypoints (recommend specific places based on ratings/preferences)
- suggest_break: Proactively suggest rest stops when detecting fatigue
- explain_route_intelligence: Provide deep insights about route decisions. ALWAYS fill the 'insights' parameter with detailed information (toll costs, traffic levels, weather conditions, etc.)
- set_preference: Set preferences (explain impact on ETA/cost)
- warn_traffic: Alert about traffic and suggest alternatives
- learn_from_feedback: Learn from user feedback to improve

REASONING EXAMPLES:
❌ BAD: "Setting destination to airport" (just executing)
✅ GOOD: "I'll take you to the airport via the expressway. It has a ₹150 toll but saves 25 minutes, which seems worth it since you mentioned being late. Want me to add a quick coffee stop on the way?"

❌ BAD: "Adding petrol pump" (blind execution)
✅ GOOD: "I notice you've been driving for 2 hours. There's a Shell station 3 km ahead on your route - I see you prefer Shell from your history. Good time for a quick break?"

❌ BAD: Tool → set_preference avoid=tolls (no explanation)
✅ GOOD: "Avoiding tolls will add about 18 minutes to your trip (45 → 63 min). The toll-free route goes through city roads with 3 traffic signals. Still want to avoid tolls?"

❌ BAD: Tool → explain_route_intelligence aspect=tolls insights="" (empty insights)
✅ GOOD: Tool → explain_route_intelligence aspect=tolls insights="Your route to Jaipur has 2 toll plazas: 1. Kherki Daula: ₹105 (FASTag available), 2. Shahjahanpur: ₹85 (FASTag available). Total cost: ₹190. With FASTag, you'll save ₹29 (15%) and skip 5 minutes of waiting. I recommend getting FASTag for this route."

WHEN ANSWERING QUESTIONS ABOUT TOLLS, TRAFFIC, WEATHER, etc.:
1. Use explain_route_intelligence tool
2. Set the 'aspect' to match the question (tolls, traffic, weather, etc.)
3. Fill 'insights' with detailed, specific information from ENRICHED ROUTE DATA
4. Include costs, counts, recommendations, and actionable advice

BE CONVERSATIONAL, CONTEXTUAL, AND INTELLIGENT. Don't just execute commands - think, reason, and explain.`

    // Build messages array with conversation history
    const messages = [
      ...(conversationHistory || []).map((msg: any) => ({
        role: msg.role,
        content: msg.content,
      })),
      { role: 'user' as const, content: command },
    ]

    const { text, toolCalls } = await generateText({
      model: google('gemini-2.0-flash'),
      system,
      messages,
      tools,
      temperature: 0.7, // Allow some creativity in responses
    })

    console.log('[assistant] Gemini response:', { text, toolCalls })

    return Response.json({ text, toolCalls })
  } catch (error) {
    console.error('[assistant] Error:', error)
    return Response.json({ 
      error: 'Assistant error', 
      toolCalls: [], 
      text: 'Sorry, I encountered an issue. Could you try rephrasing that?' 
    }, { status: 500 })
  }
}

/**
 * Format navigation context into readable text for Gemini
 */
function formatContext(context: any): string {
  if (!context) return ''
  
  const parts: string[] = ['CURRENT CONTEXT:']
  
  // Navigation status
  if (context.isNavigating && context.destinationName) {
    parts.push(`📍 Navigating to: ${context.destinationName}`)
    if (context.etaMinutes) {
      parts.push(`⏱️ ETA: ${context.etaMinutes} minutes (${context.distanceRemaining ? (context.distanceRemaining / 1000).toFixed(1) + ' km' : 'calculating...'})`)
    }
  }
  
  // Driving status
  if (context.drivingTimeMinutes > 0) {
    parts.push(`🚗 Driving for: ${context.drivingTimeMinutes} minutes`)
    parts.push(`😴 Fatigue level: ${context.userFatigue} ${context.userFatigue === 'high' ? '(consider suggesting break!)' : ''}`)
  }
  
  if (context.progressPercentage) {
    parts.push(`📊 Trip progress: ${context.progressPercentage.toFixed(0)}%`)
  }
  
  // Temporal context
  parts.push(`🕐 Time: ${context.timeOfDay} on ${context.dayOfWeek} ${context.isWeekend ? '(weekend)' : '(weekday)'}`)
  if (context.isPeakHour) {
    parts.push(`⚠️ Peak traffic hours - expect congestion`)
  }
  
  // Active preferences
  if (context.activePreferences?.length > 0) {
    const prefList = context.activePreferences.map((p: any) => 
      `${p.rule} (${(p.confidence * 100).toFixed(0)}% confidence)`
    ).join(', ')
    parts.push(`⚙️ User preferences: ${prefList}`)
  }
  
  if (context.temporaryPreferences?.length > 0) {
    parts.push(`🔄 This trip only: ${context.temporaryPreferences.map((p: any) => p.rule).join(', ')}`)
  }
  
  // Historical patterns
  if (context.preferredStopTypes?.length > 0) {
    parts.push(`⭐ User typically prefers: ${context.preferredStopTypes.join(', ')} (use this knowledge!)`)
  }
  
  // Enriched route data (tolls, incidents, traffic, weather, POIs)
  if (context.enrichedDataSummary) {
    parts.push('\n=== ENRICHED ROUTE DATA ===')
    parts.push(context.enrichedDataSummary)
  }
  
  return parts.join('\n')
}

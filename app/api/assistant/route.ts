import { z } from 'zod'
import { generateText } from 'ai'
import { google } from '@ai-sdk/google'

const tools = {
  set_destination: {
    description: 'Set or change the destination for navigation',
    inputSchema: z.object({
      destination: z.string().describe('User provided destination text, e.g., "Delhi airport"'),
    }),
  },
  add_stop: {
    description: 'Add a waypoint/stop such as cafe, petrol pump, ATM',
    inputSchema: z.object({
      category: z.string().describe('Category or type, e.g., "cafe", "petrol pump"'),
    }),
  },
  correct_route: {
    description: 'User feedback to adjust current route (e.g., took flyover, missed turn)',
    inputSchema: z.object({
      type: z.string().describe('Route correction detail, e.g., "flyover", "service road"'),
    }),
  },
  set_preference: {
    description: 'Set routing preference like avoid tolls or prefer highways. Defaults to this-trip only unless user insists.',
    inputSchema: z.object({
      avoid: z.string().optional().describe('Thing to avoid, e.g., "tolls", "traffic"'),
      prefer: z.string().optional().describe('Thing to prefer, e.g., "highways", "scenic"'),
    }),
  },
  explain_route: {
    description: 'Provide detailed explanation of current route including time, cost, alternatives, and why this route was chosen',
    inputSchema: z.object({
      aspect: z.string().optional().describe('What to explain: "cost", "time", "traffic", "tolls", or "overview"'),
    }),
  },
  get_suggestions: {
    description: 'Get proactive suggestions: nearby POIs ahead, rest stops, good stopping points based on driving time',
    inputSchema: z.object({
      type: z.string().optional().describe('Type of suggestions: "petrol", "food", "rest", "all"'),
    }),
  },
  chat: {
    description: 'General conversational response without calling tools',
    inputSchema: z.object({
      message: z.string().describe('The response to return to the user'),
    }),
  },
}

export async function POST(req: Request) {
  try {
    const { command, conversationHistory } = await req.json()

    if (!command || typeof command !== 'string') {
      return Response.json({ error: 'Missing or invalid command' }, { status: 400 })
    }

    const system = `You are a navigation copilot with real-time intelligence.

NAVIGATION ACTIONS (use tools):
- set_destination: Navigate to a location
- add_stop: Add waypoints (cafe, petrol pump, etc)
- correct_route: Acknowledge user feedback about the route
- set_preference: Set routing preferences (avoid tolls, prefer highways)

INSIGHTS & SUGGESTIONS (use tools):
- explain_route: When user asks about route costs, time, alternatives, or why this route
- get_suggestions: Proactively suggest nearby POIs (petrol, food, rest stops) when relevant

MULTI-STEP COMMANDS: You can execute multiple tools in sequence. E.g., "Take me to Delhi via Mumbai and add a coffee stop" → call set_destination('Delhi via Mumbai'), then add_stop('coffee').

For general chat, use chat tool.

Be conversational, helpful, and driving-safe. Remember conversation context.`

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
    })

    return Response.json({ text, toolCalls })
  } catch (error) {
    console.error('[assistant] Error:', error)
    return Response.json({ error: 'Assistant error', toolCalls: [], text: 'Sorry, I had trouble. Please try again.' }, { status: 500 })
  }
}

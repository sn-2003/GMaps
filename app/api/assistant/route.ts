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

    const system = `You are a navigation copilot.
For navigation actions (destination, stop, correction, preference), USE TOOLS.
For general questions or small talk, respond directly (short, friendly, driving-safe). Never just repeat the user's words; add value.
If the question is informational (e.g., weather, status), give a concise helpful answer or say you cannot fetch live data yet.
Remember previous context from the conversation to provide better responses.`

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

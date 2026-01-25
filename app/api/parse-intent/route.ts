import { generateObject } from 'ai'
import { google } from '@ai-sdk/google'
import { z } from 'zod'

// Define the response schema with explicit entity properties
const intentSchema = z.object({
  intent: z.enum(['navigate', 'add_stop', 'correct_route', 'preference', 'unknown']),
  entities: z.object({
    destination: z.string().optional(),
    category: z.string().optional(),
    type: z.string().optional(),
    avoid: z.string().optional(),
    prefer: z.string().optional(),
  }).optional(),
  confidence: z.number().min(0).max(1),
})

export type ParseIntentResponse = z.infer<typeof intentSchema>

export async function POST(req: Request) {
  try {
    const { command } = await req.json()

    if (!command || typeof command !== 'string') {
      return Response.json(
        { error: 'Missing or invalid command field' },
        { status: 400 }
      )
    }

    // Create a focused prompt for intent parsing
    const prompt = `You are a navigation assistant that parses user commands.

User command: "${command}"

Parse the command and return ONLY a JSON object (no markdown, no explanation) with:
- intent: one of [navigate, add_stop, correct_route, preference, unknown]
- entities: object with relevant extracted data (empty if none)
- confidence: number between 0 and 1 indicating how confident you are

Intent categories:
- navigate: Instructions to go to a location
- add_stop: Request to add a waypoint or stop
- correct_route: Feedback about the current route (e.g., "I took the flyover")
- preference: Route preferences (e.g., "avoid tolls", "prefer highways")
- unknown: Anything else

Examples:
- "Take me to the coffee shop" → {"intent":"navigate","entities":{"destination":"coffee shop"},"confidence":0.95}
- "Add a gas station" → {"intent":"add_stop","entities":{"type":"gas station"},"confidence":0.9}
- "I took the flyover" → {"intent":"correct_route","entities":{"type":"flyover"},"confidence":0.9}
- "Avoid tolls" → {"intent":"preference","entities":{"avoid":"tolls"},"confidence":0.95}

Return ONLY valid JSON.`

    const { object } = await generateObject({
      model: google('gemini-2.0-flash'),
      schema: intentSchema,
      messages: [
        {
          role: 'user',
          content: prompt,
        },
      ],
    })

    console.log('[v0] Parsed intent:', object)

    return Response.json(object)
  } catch (error) {
    console.error('[v0] Intent parsing error:', error)
    return Response.json(
      { 
        error: 'Failed to parse intent',
        intent: 'unknown',
        entities: {},
        confidence: 0
      },
      { status: 500 }
    )
  }
}

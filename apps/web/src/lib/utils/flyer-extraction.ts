import { anthropic } from "@ai-sdk/anthropic"
import { tracked } from "@/lib/ai-usage/tracked"
import { generateObject } from "ai"
import { eventSchema, type EventData } from "@/lib/schemas/event-schema"
import { z } from "zod"

export const FLYER_MODEL = "claude-sonnet-5"

// Claude's structured outputs reject number ranges and some regex patterns, so the model gets a
// plain schema and every value is checked against eventSchema afterwards.
const flyerModelSchema = z.object({
  title: z.string().nullable().describe("The event title"),
  date: z.string().nullable().describe("Event date as YYYY-MM-DD"),
  location: z.string().nullable().describe("Venue name or address"),
  organizer_name: z.string().nullable().describe("Who organizes the event"),
  organizer_email: z.string().nullable().describe("Contact email address"),
  description: z.string().nullable().describe("What the event is about"),
  time: z.string().nullable().describe("Start time as HH:MM (24-hour)"),
  end_time: z.string().nullable().describe("End time as HH:MM (24-hour)"),
  organizer_phone: z.string().nullable().describe("Contact phone number"),
  category: z.string().nullable().describe("One category from the list in the instructions"),
  website_url: z.string().nullable().describe("Full URL including https://"),
  ticket_price: z.number().nullable().describe("Price in Euros, 0 if free"),
  max_attendees: z.number().nullable().describe("Maximum number of attendees"),
})

export type FlyerData = { [K in keyof z.infer<typeof flyerModelSchema>]: EventData[K] | null }

/** Keep only the values that eventSchema accepts; everything else becomes null. */
export function cleanFlyerData(raw: z.infer<typeof flyerModelSchema>): FlyerData {
  return Object.fromEntries(
    Object.entries(raw).map(([key, value]) => {
      const parsed = eventSchema.shape[key as keyof typeof raw].safeParse(value)
      return [key, parsed.success ? parsed.data : null]
    })
  ) as FlyerData
}

/**
 * Extract event information from an uploaded flyer image using Claude
 *
 * @param imageUrl - Public URL of the uploaded image (from Supabase storage)
 * @returns Extracted event data or null if extraction fails
 */
export async function extractEventFromFlyer(
  imageUrl: string
): Promise<FlyerData | null> {
  try {
    const apiKey = process.env.ANTHROPIC_API_KEY

    if (!apiKey) {
      console.error("ANTHROPIC_API_KEY is not configured")
      return null
    }

    const result = await generateObject({
      model: tracked(anthropic(FLYER_MODEL), "flyer.extraction"),
      schema: flyerModelSchema,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `You are an expert at extracting information from event flyers and posters.

Analyze this image and extract ALL event information you can find. Look for:

1. **Event Title**: The main headline or name of the event
2. **Date**: Any date mentioned (convert to YYYY-MM-DD format). Today's date is ${new Date().toISOString().split("T")[0]}
3. **Time**: Start time (convert to HH:MM 24-hour format)
4. **End Time**: End time if mentioned (convert to HH:MM 24-hour format)
5. **Location**: Venue name, address, or location mentioned
6. **Description**: Any descriptive text about what the event is about
7. **Organizer Name**: Who is organizing or hosting the event
8. **Organizer Email**: Contact email if present
9. **Organizer Phone**: Contact phone number if present
10. **Category**: What type of event is this? (Musik, Sport, Kultur, Bildung, Familie, Essen & Trinken, Natur, Gesundheit, Technologie, Sonstiges)
11. **Website**: Any URLs or web addresses mentioned
12. **Ticket Price**: Price information (extract number only, use 0 for "free" or "kostenlos")
13. **Max Attendees**: Any mention of capacity or attendee limits

**Important extraction rules:**
- For dates: Convert German month names (Januar, Februar, März, etc.) to YYYY-MM-DD format
- For times: Convert to 24-hour format (e.g., "7:00 PM" → "19:00")
- For prices: Extract only the numeric value in Euros
- For categories: Choose the most fitting category from the list
- If information is not present or unclear, return null for that field
- Do not make up or hallucinate information
- Extract text exactly as it appears (preserve German umlauts, special characters)

Return only the structured data. Be thorough and extract everything visible.`,
            },
            {
              type: "image",
              image: imageUrl,
            },
          ],
        },
      ],
    })

    // Validate the extracted data
    if (!result || !result.object) {
      console.warn("Failed to extract data from flyer")
      return null
    }

    const extractedData = cleanFlyerData(result.object)

    // Log what was extracted for debugging
    console.log("Extracted flyer data:", {
      hasTitle: !!extractedData.title,
      hasDate: !!extractedData.date,
      hasLocation: !!extractedData.location,
      hasOrganizer: !!extractedData.organizer_name,
      fieldsExtracted: Object.keys(extractedData).filter(
        (key) => extractedData[key as keyof typeof extractedData] != null
      ),
    })

    return extractedData
  } catch (error) {
    console.error("Flyer extraction error:", error)
    return null
  }
}

/**
 * Determine if an uploaded image looks like an event flyer
 * Uses Claude to classify the image
 *
 * @param imageUrl - Public URL of the uploaded image (from Supabase storage)
 * @returns true if image appears to be an event flyer
 */
export async function isEventFlyer(
  imageUrl: string
): Promise<boolean> {
  try {
    const apiKey = process.env.ANTHROPIC_API_KEY

    if (!apiKey) {
      console.error("ANTHROPIC_API_KEY is not configured")
      return false
    }

    // Simple yes/no classification using Zod schema
    const flyerClassificationSchema = z.object({
      isFlyer: z.boolean().describe("True if the image appears to be an event flyer"),
      confidence: z.number().describe("Confidence score between 0 and 1"),
      reason: z.string().describe("Brief explanation of the decision"),
    })

    const result = await generateObject({
      model: tracked(anthropic(FLYER_MODEL), "flyer.extraction"),
      schema: flyerClassificationSchema,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `Analyze this image and determine if it's an event flyer, poster, or announcement.

An event flyer typically contains:
- Event title or headline
- Date and/or time information
- Location or venue
- Descriptive text about an event
- Contact information
- Visual design promoting an event

Return:
- isFlyer: true if this looks like an event flyer/poster, false otherwise
- confidence: 0-1 score of how confident you are
- reason: Brief explanation of your decision

Be lenient - even informal or hand-made flyers should return true.`,
            },
            {
              type: "image",
              image: imageUrl,
            },
          ],
        },
      ],
    })

    const classification = result.object
    console.log("Flyer classification:", classification)

    return classification.isFlyer && classification.confidence > 0.5
  } catch (error) {
    console.error("Flyer classification error:", error)
    return false
  }
}

/**
 * Convert File to base64 data URL for API transmission
 */
export async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.readAsDataURL(file)
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = (error) => reject(error)
  })
}

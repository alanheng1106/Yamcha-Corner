import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { LOCALE_COOKIE } from '@/lib/i18n/locales'
import {
  AiNotConfiguredError,
  VISION_MODEL,
  createChatCompletion,
  resolveModel,
  streamChatCompletion,
  visionUserContent,
  type ChatMessage,
  type ReasoningEffort,
  type ToolCall,
  type ToolDefinition,
} from '@/lib/ai/provider'
import { buildChatTools, findChatTool } from '@/lib/ai/tools'

// POST /api/chat — streams the assistant's answer over SSE.
//
// Wire protocol (each event is "data: <json>\n\n"):
//   { type: 'delta', text }        — answer text chunk
//   { type: 'tool', name }         — the model is calling a tool
//   { type: 'error', message }     — degraded but stream stays open
//   { type: 'done' }               — stream finished
//
// Auth: Supabase session cookie (the proxy refreshes it before the
// route runs). getCurrentUser() is not used because it redirects to
// /login on missing sessions — a route handler must answer 401 itself.

const MAX_TOOL_ROUNDS = 5
const MAX_INPUT_MESSAGES = 40
const MAX_IMAGES_PER_MESSAGE = 4
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const DATA_URL_PATTERN = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/

type RequestBody = {
  messages?: { role: 'user' | 'assistant'; content: string }[]
  model?: string
  effort?: string
  // Image attachments for the LAST user message, as data URLs.
  images?: unknown[]
}

// Server-side validation of attachment data URLs: right prefix, allowed
// MIME, bounded count and decoded size.
function sanitizeImages(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (item): item is string =>
        typeof item === 'string' && DATA_URL_PATTERN.test(item)
    )
    .filter((url) => {
      // base64 decodes to ~3/4 of its length; a quick upper bound check
      // avoids decoding megabytes just to reject them.
      const base64Length = url.length - url.indexOf(',') - 1
      return (base64Length * 3) / 4 <= MAX_IMAGE_BYTES
    })
    .slice(0, MAX_IMAGES_PER_MESSAGE)
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: RequestBody
  try {
    body = (await request.json()) as RequestBody
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const history = (body.messages ?? [])
    .filter(
      (m) =>
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string' &&
        m.content.trim() !== ''
    )
    .slice(-MAX_INPUT_MESSAGES)
  if (history.length === 0) {
    return NextResponse.json({ error: 'No messages provided' }, { status: 400 })
  }

  // Client-requested model is allowlisted in resolveModel; effort is
  // constrained to the three documented levels.
  const model = resolveModel(body.model)
  const effort: ReasoningEffort | undefined =
    body.effort === 'low' || body.effort === 'medium' || body.effort === 'high'
      ? body.effort
      : undefined
  // Attachments apply to the newest user message only.
  const images = sanitizeImages(body.images)
  const useVision = images.length > 0

  // Reply language follows the locale cookie (see app/actions/locale.ts).
  const cookieStore = await cookies()
  const locale = cookieStore.get(LOCALE_COOKIE)?.value

  const { data: profile } = await supabase
    .from('profiles')
    .select('display_name, role')
    .eq('id', user.id)
    .single()

  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }

      try {
        await runConversation(history, profile, supabase, send, {
          model: useVision ? VISION_MODEL : model,
          effort,
          images,
          locale,
        })
      } catch (err) {
        if (err instanceof AiNotConfiguredError) {
          send({ type: 'error', message: err.message })
        } else {
          const reason = err instanceof Error ? err.message : 'unexpected error'
          send({ type: 'error', message: `AI provider failed: ${reason}` })
        }
      } finally {
        send({ type: 'done' })
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    },
  })
}

async function runConversation(
  history: { role: 'user' | 'assistant'; content: string }[],
  profile: { display_name: string | null; role: string | null } | null,
  supabase: Awaited<ReturnType<typeof createClient>>,
  send: (event: Record<string, unknown>) => void,
  options: { model?: string; effort?: ReasoningEffort; images: string[]; locale?: string }
) {
  const definitions = buildChatTools(supabase).map((tool) => tool.definition)

  // Locale cookie drives the reply language; the model still gets
  // English tool schemas, only the user-facing prose language changes.
  const replyLanguage =
    options.locale === 'ms'
      ? 'Always reply in Bahasa Melayu (Malaysian Malay), keeping technical terms and numbers clear.'
      : 'Reply in English.'

  const systemPrompt = [
    'You are the assistant built into Yamcha Corner, a dashboard for a Malaysian food business.',
    `Today is ${new Date().toISOString().slice(0, 10)}.`,
    profile?.display_name
      ? `You are talking to ${profile.display_name} (${profile.role ?? 'user'}).`
      : 'You are talking to a signed-in dashboard user.',
    'Answer questions about sales, forecasts, peak hours, stockouts, profit, inventory, waste and expenses using the tools available to you. Always call a tool rather than guessing business numbers.',
    'If a tool returns an error or no data, say so plainly instead of inventing figures.',
    'Keep answers concise and conversational: short paragraphs, numbers rounded sensibly, currency in RM.',
    replyLanguage,
  ].join(' ')

  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    ...history.map((m) => ({ role: m.role, content: m.content })),
  ]

  // Image turns: replace the newest user message with multipart vision
  // content. Tools are skipped for the vision call (the vision model's
  // job is to describe the image; follow-up text turns get tools back).
  const images = options.images
  if (images.length > 0) {
    const lastUserIdx = findLastIndex(messages, (m) => m.role === 'user')
    if (lastUserIdx !== -1) {
      const lastUser = messages[lastUserIdx]
      const text =
        typeof lastUser.content === 'string' ? lastUser.content : ''
      messages[lastUserIdx] = {
        role: 'user',
        content: visionUserContent(
          text === '' ? 'Please look at the attached image(s).' : text,
          images
        ),
      }
    }
  }

  // Tool-call rounds use non-streaming completions so the full
  // tool_calls array is available at once; the final text answer is
  // streamed. Streaming responses whose deltas contain tool calls
  // degrade to a non-streaming retry below.
  const toolDefinitions = images.length > 0 ? [] : definitions
  try {
    await answerConversation(messages, toolDefinitions, options, send, supabase)
  } catch (err) {
    if (images.length === 0) throw err
    // Vision call failed: retry text-only so the user still gets an
    // answer, with an honest note that the image couldn't be seen.
    for (const chunk of chunkText(
      'I could not read the attached image(s), so here is my best text-only answer.\n\n'
    )) {
      send({ type: 'delta', text: chunk })
    }
    const textMessages: ChatMessage[] = [
      messages[0], // system prompt
      ...history.map((m) => ({ role: m.role, content: m.content })),
    ]
    await answerConversation(
      textMessages,
      definitions,
      { model: undefined, effort: options.effort },
      send,
      supabase
    )
  }
}

// Shared answer path: tool-call rounds + the final streamed answer.
// tools are constructed per-call (they close over the supabase client).
async function answerConversation(
  messages: ChatMessage[],
  definitions: ToolDefinition[],
  options: { model?: string; effort?: ReasoningEffort },
  send: (event: Record<string, unknown>) => void,
  supabase: Awaited<ReturnType<typeof createClient>>
) {
  const tools = buildChatTools(supabase)
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const choices = await createChatCompletion(messages, definitions, options)
    const message = choices[0]?.message
    if (!message) throw new Error('AI provider returned no choices')

    const toolCalls = message.tool_calls ?? []
    if (toolCalls.length === 0) {
      messages.push({ role: 'assistant', content: message.content ?? '' })
      continue
    }

    messages.push({
      role: 'assistant',
      content: message.content ?? null,
      tool_calls: toolCalls,
    })

    for (const call of toolCalls) {
      await executeToolCall(call, tools, messages, send)
    }

    const next = await createChatCompletion(messages, [], options)
    const answer = next[0]?.message?.content
    if (answer) {
      messages.push({ role: 'assistant', content: answer })
    }

    // Stream the answer text as if it arrived token by token: the
    // model already produced it, but the client protocol is delta-based.
    for (const chunk of chunkText(answer ?? '')) {
      send({ type: 'delta', text: chunk })
    }
    return
  }

  // Tool budget exhausted — make one final call without tools and
  // stream whatever answer it produces.
  for await (const delta of streamChatCompletion(messages, [], options)) {
    if (delta.text) send({ type: 'delta', text: delta.text })
  }
}

async function executeToolCall(
  call: ToolCall,
  tools: ReturnType<typeof buildChatTools>,
  messages: ChatMessage[],
  send: (event: Record<string, unknown>) => void
) {
  send({ type: 'tool', name: call.function.name })

  let args: Record<string, unknown>
  try {
    args = JSON.parse(call.function.arguments || '{}') as Record<string, unknown>
  } catch {
    args = {}
  }

  const tool = findChatTool(tools, call.function.name)
  let result: unknown
  if (!tool) {
    result = { error: `unknown tool: ${call.function.name}` }
  } else {
    try {
      result = await tool.execute(args)
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'tool failed'
      result = { error: reason }
    }
  }

  messages.push({
    role: 'tool',
    tool_call_id: call.id,
    content: JSON.stringify(result),
  })
}

// Chunking for already-complete answers so the client sees the same
// progressive rendering as real streaming.
function chunkText(text: string): string[] {
  if (text.length === 0) return []
  const chunks: string[] = []
  const size = 24
  for (let i = 0; i < text.length; i += size) {
    chunks.push(text.slice(i, i + size))
  }
  return chunks
}

// Last index matching predicate, or -1 (Array.prototype.findLastIndex
// equivalent kept simple for older TS lib targets).
function findLastIndex<T>(
  items: T[],
  predicate: (item: T) => boolean
): number {
  for (let i = items.length - 1; i >= 0; i--) {
    if (predicate(items[i])) return i
  }
  return -1
}

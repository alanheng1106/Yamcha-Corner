import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  AiNotConfiguredError,
  createChatCompletion,
  resolveModel,
  streamChatCompletion,
  type ChatMessage,
  type ReasoningEffort,
  type ToolCall,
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

type RequestBody = {
  messages?: { role: 'user' | 'assistant'; content: string }[]
  model?: string
  effort?: string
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
        await runConversation(history, profile, supabase, send, { model, effort })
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
  options: { model?: string; effort?: ReasoningEffort }
) {
  const tools = buildChatTools(supabase)
  const definitions = tools.map((tool) => tool.definition)

  const systemPrompt = [
    'You are the assistant built into Yamcha Corner, a dashboard for a Malaysian food business.',
    `Today is ${new Date().toISOString().slice(0, 10)}.`,
    profile?.display_name
      ? `You are talking to ${profile.display_name} (${profile.role ?? 'user'}).`
      : 'You are talking to a signed-in dashboard user.',
    'Answer questions about sales, forecasts, peak hours, stockouts, profit, inventory, waste and expenses using the tools available to you. Always call a tool rather than guessing business numbers.',
    'If a tool returns an error or no data, say so plainly instead of inventing figures.',
    'Keep answers concise and conversational: short paragraphs, numbers rounded sensibly, currency in RM.',
  ].join(' ')

  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    ...history.map((m) => ({ role: m.role, content: m.content })),
  ]

  // Tool-call rounds use non-streaming completions so the full
  // tool_calls array is available at once; the final text answer is
  // streamed. Streaming responses whose deltas contain tool calls
  // degrade to a non-streaming retry below.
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

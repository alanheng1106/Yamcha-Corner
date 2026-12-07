import 'server-only'

// Thin typed wrapper around an OpenAI-compatible /chat/completions
// endpoint (the ilmu provider). Two helpers:
//   - createChatCompletion(): non-streaming, used for tool-call rounds
//     where we need the full response before continuing.
//   - streamChatCompletion(): SSE-parsed streaming for the final answer.
// No SDK dependency — the API is small enough to hand-roll.

const BASE_URL = process.env.AI_BASE_URL ?? ''
const API_KEY = process.env.AI_API_KEY ?? ''

export class AiNotConfiguredError extends Error {
  constructor() {
    super(
      'AI chat is not configured: set AI_API_KEY, AI_BASE_URL and AI_MODEL in the environment.'
    )
    this.name = 'AiNotConfiguredError'
  }
}

export type ChatMessage =
  | { role: 'system' | 'user' | 'assistant'; content: string }
  | {
      role: 'assistant'
      content: string | null
      tool_calls: ToolCall[]
    }
  | { role: 'tool'; tool_call_id: string; content: string }
  | {
      // Vision turn: user message with image data URLs attached.
      role: 'user'
      content: Array<
        | { type: 'text'; text: string }
        | { type: 'image_url'; image_url: { url: string } }
      >
    }

export type ToolCall = {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export type ToolDefinition = {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export type ChatCompletionChoice = {
  message: {
    role: 'assistant'
    content: string | null
    tool_calls?: ToolCall[]
  }
  finish_reason: string | null
}

export type StreamDelta = {
  text?: string
  toolCalls?: (Partial<ToolCall> & { index?: number })[]
}

export function isAiConfigured(): boolean {
  return Boolean(BASE_URL && API_KEY)
}

function requireConfig(): { baseUrl: string; apiKey: string } {
  if (!BASE_URL || !API_KEY) throw new AiNotConfiguredError()
  // Trim a trailing slash so base + path concatenation always works.
  return { baseUrl: BASE_URL.replace(/\/+$/, ''), apiKey: API_KEY }
}

export function aiModel(): string {
  return process.env.AI_MODEL ?? 'ilmu-glm-5.3'
}

// Vision-capable model used when a message carries images.
export const VISION_MODEL = 'ilmu-vision-v1.3'

// Builds the multipart user content for an image-bearing turn.
// images are validated data URLs by the time they reach here.
export function visionUserContent(
  text: string,
  images: string[]
): Array<
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
> {
  return [
    { type: 'text', text },
    ...images.map((url) => ({
      type: 'image_url' as const,
      image_url: { url },
    })),
  ]
}

// Models the chat route may accept from the client. Anything else falls
// back to the configured default, so arbitrary model names never reach
// the provider.
export const ALLOWED_MODELS = [
  'ilmu-glm-5.3',
  'ilmu-glm-5.3-flash',
  'ilmu-mini-v3.3',] as const

export type ReasoningEffort = 'low' | 'medium' | 'high'

export function resolveModel(requested: string | undefined): string {
  return ALLOWED_MODELS.includes(requested as (typeof ALLOWED_MODELS)[number])
    ? (requested as string)
    : aiModel()
}

function effortOption(effort: ReasoningEffort | undefined) {
  // OpenAI-compatible reasoning-effort parameter; providers that don't
  // support it ignore unknown body fields.
  return effort ? { reasoning_effort: effort } : {}
}

export async function createChatCompletion(
  messages: ChatMessage[],
  tools: ToolDefinition[],
  options: { model?: string; effort?: ReasoningEffort } = {}
): Promise<ChatCompletionChoice[]> {
  const { baseUrl, apiKey } = requireConfig()
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: options.model ?? aiModel(),
      messages,
      ...effortOption(options.effort),
      ...(tools.length > 0 ? { tools, tool_choice: 'auto' } : {}),
    }),
    // Tool rounds are fast; a stuck round should fail the request rather
    // than hang the SSE stream open.
    signal: AbortSignal.timeout(90_000),
  })
  if (!res.ok) {
    throw new Error(`AI provider responded ${res.status}`)
  }
  const body = (await res.json()) as { choices?: ChatCompletionChoice[] }
  return body.choices ?? []
}

export async function* streamChatCompletion(
  messages: ChatMessage[],
  tools: ToolDefinition[],
  options: { model?: string; effort?: ReasoningEffort } = {}
): AsyncGenerator<StreamDelta> {
  const { baseUrl, apiKey } = requireConfig()
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: options.model ?? aiModel(),
      messages,
      stream: true,
      ...effortOption(options.effort),
      ...(tools.length > 0 ? { tools, tool_choice: 'auto' } : {}),
    }),
    signal: AbortSignal.timeout(120_000),
  })
  if (!res.ok || !res.body) {
    throw new Error(`AI provider responded ${res.status}`)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    // SSE frames are separated by a blank line; within a frame, lines
    // are "event:" / "data:". We only care about data lines.
    let separator = buffer.indexOf('\n\n')
    while (separator !== -1) {
      const frame = buffer.slice(0, separator)
      buffer = buffer.slice(separator + 2)
      separator = buffer.indexOf('\n\n')

      for (const line of frame.split('\n')) {
        if (!line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (!payload || payload === '[DONE]') continue
        try {
          const chunk = JSON.parse(payload) as {
            choices?: {
              delta?: {
                content?: string | null
                tool_calls?: (Partial<ToolCall> & { index?: number })[]
              }
            }[]
          }
          const delta = chunk.choices?.[0]?.delta
          if (!delta) continue
          if (delta.content || delta.tool_calls) {
            yield {
              text: delta.content ?? undefined,
              toolCalls: delta.tool_calls,
            }
          }
        } catch {
          // Keep-alive comments or split JSON: skip malformed frames.
        }
      }
    }
  }
}

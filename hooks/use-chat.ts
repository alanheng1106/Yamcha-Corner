'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import { useLanguage } from '@/components/i18n/language-provider'

// Client state machine for the chat assistant. Owns message list state,
// SSE consumption of POST /api/chat, and Supabase persistence of both
// conversations and messages (RLS scopes rows to the current user).

export type ChatUiMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  // Data URLs of images attached to user messages.
  images?: string[]
}

export type ChatConversation = {
  id: string
  title: string
  updated_at: string
}

type StreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'tool'; name: string }
  | { type: 'error'; message: string }
  | { type: 'done' }

export type ChatModel = 'ilmu-glm-5.3' | 'ilmu-glm-5.3-flash' | 'ilmu-mini-v3.3'
export type ChatEffort = 'low' | 'medium' | 'high'

type UseChatOptions = {
  // Callback after a new conversation is created so the page can
  // refresh its thread list and stay on the right conversation.
  onConversationCreated?: (conversation: ChatConversation) => void
}

type SendMessageOptions = {
  model?: ChatModel
  effort?: ChatEffort
  images?: string[]
}

function localId(): string {
  return `local-${crypto.randomUUID()}`
}

export function useChat({ onConversationCreated }: UseChatOptions = {}) {
  const { t } = useLanguage()
  const [messages, setMessages] = useState<ChatUiMessage[]>([])
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [isStreaming, setIsStreaming] = useState(false)
  // Tool names announced during the current stream, for status chips.
  const [activeTools, setActiveTools] = useState<string[]>([])

  const supabase = useRef(createClient()).current
  const conversationIdRef = useRef<string | null>(null)
  // Synced in an effect so sendMessage() always sees the latest
  // conversation without re-creating the callback every render.
  useEffect(() => {
    conversationIdRef.current = conversationId
  }, [conversationId])

  const loadConversation = useCallback(
    async (id: string) => {
      const { data, error } = await supabase
        .from('chat_messages')
        .select('id, role, content, attachments, created_at')
        .eq('conversation_id', id)
        .order('created_at', { ascending: true })
      if (error) {
        toast.error(t('chat.couldNotLoadConversation'), { description: error.message })
        return
      }
      setMessages(
        (data ?? []).map((row) => ({
          id: row.id,
          role: row.role,
          content: row.content,
          images:
            row.attachments && row.attachments.length > 0
              ? row.attachments
              : undefined,
        }))
      )
      setConversationId(id)
    },
    [supabase]
  )

  const startNewConversation = useCallback(() => {
    setMessages([])
    setConversationId(null)
    setActiveTools([])
  }, [])

  const sendMessage = useCallback(
    async (text: string, options: SendMessageOptions = {}) => {
      const trimmed = text.trim()
      const hasImages = (options.images?.length ?? 0) > 0
      if ((trimmed === '' && !hasImages) || isStreaming) return

      const userMessage: ChatUiMessage = {
        id: localId(),
        role: 'user',
        content: trimmed,
        images: options.images && options.images.length > 0 ? options.images : undefined,
      }
      const assistantId = localId()
      setMessages((prev) => [
        ...prev,
        userMessage,
        { id: assistantId, role: 'assistant', content: '' },
      ])
      setIsStreaming(true)
      setActiveTools([])

      // Resolve (or create) the conversation before streaming so the
      // user message can be persisted immediately.
      let convId = conversationIdRef.current
      try {
        if (!convId) {
          const { data: created, error: createError } = await supabase
            .from('chat_conversations')
            .insert({
              title: (trimmed === '' ? 'Image' : trimmed).slice(0, 60),
              user_id: (await supabase.auth.getUser()).data.user?.id ?? '',
            })
            .select('id, title, updated_at')
            .single()
          if (createError || !created) {
            throw new Error(createError?.message ?? 'conversation not created')
          }
          convId = created.id
          setConversationId(convId)
          onConversationCreated?.(created)
        }
        const { error: insertError } = await supabase.from('chat_messages').insert({
          conversation_id: convId,
          role: 'user',
          content: trimmed,
          attachments: userMessage.images ?? [],
        })
        if (insertError) {
          toast.error(t('chat.messageNotSaved'), { description: insertError.message })
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'unknown error'
        toast.error(t('chat.historyNotSaved'), { description: reason })
      }

      // History for the model: everything before the in-flight assistant
      // placeholder, plus the new user message.
      const history = [...messages, userMessage].map((m) => ({
        role: m.role,
        content: m.content,
      }))

      let answer = ''
      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            messages: history,
            model: options.model,
            effort: options.effort,
            images: options.images,
          }),
        })
        if (!res.ok || !res.body) {
          if (res.status === 401) {
            toast.error(t('chat.sessionExpired'), {
              description: t('chat.sessionExpiredHint'),
            })
          } else {
            toast.error(t('chat.requestFailed'), { description: `HTTP ${res.status}` })
          }
          setMessages((prev) => prev.filter((m) => m.id !== assistantId))
          return
        }

        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        let streamError: string | null = null

        const handleEvent = (event: StreamEvent) => {
          if (event.type === 'delta') {
            answer += event.text
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: answer } : m
              )
            )
          } else if (event.type === 'tool') {
            setActiveTools((prev) =>
              prev.includes(event.name) ? prev : [...prev, event.name]
            )
          } else if (event.type === 'error') {
            streamError = event.message
          }
        }

        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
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
                handleEvent(JSON.parse(payload) as StreamEvent)
              } catch {
                // Skip malformed frames.
              }
            }
          }
        }

        if (streamError) {
          toast.error(t('chat.assistantError'), { description: streamError })
          if (answer === '') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content:
                        t('chat.fallbackError'),
                    }
                  : m
              )
            )
            return
          }
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'network error'
        toast.error(t('chat.connectionLost'), { description: reason })
        setMessages((prev) => prev.filter((m) => m.id !== assistantId))
        return
      } finally {
        setIsStreaming(false)
        setActiveTools([])
      }

      // Persist the completed answer (only when non-empty).
      if (convId && answer.trim() !== '') {
        const { error } = await supabase.from('chat_messages').insert({
          conversation_id: convId,
          role: 'assistant',
          content: answer,
        })
        if (error) {
          toast.error(t('chat.messageNotSaved'), { description: error.message })
        }
      }
    },
    [isStreaming, messages, onConversationCreated, supabase]
  )

  return {
    messages,
    conversationId,
    isStreaming,
    activeTools,
    loadConversation,
    startNewConversation,
    sendMessage,
  }
}

export type ChatApi = ReturnType<typeof useChat>

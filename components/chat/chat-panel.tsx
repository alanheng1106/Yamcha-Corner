'use client'

import { useEffect, useRef, useState } from 'react'
import { BotIcon, Loader2Icon, SendIcon, WrenchIcon } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { useChat, type ChatUiMessage } from '@/hooks/use-chat'

// Shared chat surface used by both the floating widget and the /chat
// page. Callers that need to coordinate with a thread list own the
// useChat() instance and pass it in; the floating widget passes its own.

export type ChatApi = ReturnType<typeof useChat>

const TOOL_LABELS: Record<string, string> = {
  sales_summary: 'sales summary',
  sales_trend: 'sales trend',
  product_forecast: 'demand forecast',
  peak_hours: 'peak hours',
  stockout_risk: 'stockout risk',
  profit_summary: 'profit summary',
  profit_forecast: 'profit forecast',
  low_stock: 'inventory levels',
  recent_waste: 'waste records',
  recent_expenses: 'expenses',
}

function toolLabel(name: string): string {
  return TOOL_LABELS[name] ?? name.replaceAll('_', ' ')
}

export function ChatPanel({
  className,
  chat,
}: {
  className?: string
  chat: ChatApi
}) {
  const { messages, isStreaming, activeTools, sendMessage } = chat
  const [draft, setDraft] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)

  // Keep the newest message in view while the answer streams in.
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages])

  function submit() {
    const text = draft
    setDraft('')
    void sendMessage(text)
  }

  return (
    <div
      className={cn(
        'flex min-h-0 flex-col overflow-hidden rounded-xl border bg-background',
        className
      )}
    >
      <div
        ref={scrollRef}
        className="flex-1 space-y-4 overflow-y-auto p-4"
        role="log"
        aria-live="polite"
      >
        {messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted-foreground">
            <BotIcon className="size-8 text-primary/60" />
            <p className="text-sm font-medium text-foreground">
              Ask about your business
            </p>
            <p className="max-w-64 text-xs">
              Sales, forecasts, peak hours, stockouts, profit, inventory,
              waste or expenses — I&apos;ll pull the numbers for you.
            </p>
          </div>
        )}

        {messages.map((message) => (
          <MessageBubble key={message.id} message={message} />
        ))}

        {isStreaming && activeTools.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {activeTools.map((name) => (
              <span
                key={name}
                className="inline-flex items-center gap-1 rounded-full border bg-muted px-2 py-0.5 text-xs text-muted-foreground"
              >
                <Loader2Icon className="size-3 animate-spin" />
                checking {toolLabel(name)}…
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="border-t p-3">
        <div className="flex items-end gap-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
            rows={1}
            placeholder="Ask anything…"
            aria-label="Chat message"
            disabled={isStreaming}
            className="max-h-32 min-h-8 flex-1 resize-none rounded-lg border border-input bg-transparent px-3 py-1.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
          />
          <Button
            size="icon"
            onClick={submit}
            disabled={isStreaming || draft.trim() === ''}
            aria-label="Send message"
          >
            <SendIcon />
          </Button>
        </div>
        <p className="mt-1.5 text-center text-[0.65rem] text-muted-foreground">
          Enter to send · Shift+Enter for a new line
        </p>
      </div>
    </div>
  )
}

function MessageBubble({ message }: { message: ChatUiMessage }) {
  const isUser = message.role === 'user'
  return (
    <div className={cn('flex gap-2.5', isUser && 'flex-row-reverse')}>
      <div
        className={cn(
          'flex size-7 shrink-0 items-center justify-center rounded-full border',
          isUser
            ? 'bg-primary text-primary-foreground'
            : 'bg-muted text-muted-foreground'
        )}
      >
        {isUser ? (
          <span className="text-xs font-semibold">You</span>
        ) : (
          <BotIcon className="size-4" />
        )}
      </div>
      <div
        className={cn(
          'max-w-[80%] rounded-xl px-3 py-2 text-sm whitespace-pre-wrap',
          isUser
            ? 'bg-primary text-primary-foreground'
            : 'border bg-muted/50 text-foreground'
        )}
      >
        {message.content === '' ? (
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <Loader2Icon className="size-3.5 animate-spin" />
            <WrenchIcon className="size-3.5" />
          </span>
        ) : (
          message.content
        )}
      </div>
    </div>
  )
}

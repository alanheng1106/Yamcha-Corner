'use client'

import { useState } from 'react'
import { Streamdown } from 'streamdown'
import {
  ArrowUpIcon,
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  Loader2Icon,
} from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import {
  Bubble,
  BubbleContent,
} from '@/components/ui/bubble'
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
} from '@/components/ui/message'
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/components/ui/message-scroller'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '@/components/ui/input-group'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  type ChatApi,
  type ChatUiMessage,
  type ChatModel,
  type ChatEffort,
} from '@/hooks/use-chat'

// Shared chat surface used by both the floating widget and the /chat
// page, built on the shadcn AI elements (message scroller, message,
// bubble, input group). Callers that need to coordinate with a thread
// list own the useChat() instance and pass it in.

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

const SUGGESTIONS = [
  "Summarize last month's sales",
  'Which ingredients are low on stock?',
  'Show recent waste',
  'Top expenses this month',
]

const MODELS: { value: ChatModel; label: string; hint: string }[] = [
  { value: 'ilmu-glm-5.3', label: 'ilmu glm-5.3', hint: 'Most capable' },
  { value: 'ilmu-glm-5.3-flash', label: 'glm-5.3 flash', hint: 'Fastest' },
  { value: 'ilmu-mini-v3.3', label: 'mini v3.3', hint: 'Lightweight' },
]

const EFFORTS: { value: ChatEffort; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
]

export function ChatPanel({
  className,
  chat,
}: {
  className?: string
  chat: ChatApi
}) {
  const { messages, isStreaming, activeTools, sendMessage } = chat
  const [draft, setDraft] = useState('')
  const [model, setModel] = useState<ChatModel>('ilmu-glm-5.3')
  const [effort, setEffort] = useState<ChatEffort>('medium')

  function submit() {
    const text = draft
    if (text.trim() === '' || isStreaming) return
    setDraft('')
    void sendMessage(text, { model, effort })
  }

  return (
    <div
      className={cn(
        'flex min-h-0 flex-col overflow-hidden rounded-xl border bg-background',
        className
      )}
    >
      <MessageScrollerProvider autoScroll>
        <MessageScroller className="flex min-h-0 flex-1 flex-col">
          <MessageScrollerViewport>
            <MessageScrollerContent role="log" aria-live="polite">
              {messages.length === 0 && !isStreaming ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 py-8 text-center text-muted-foreground">
                  <BotIcon className="size-8 text-primary/60" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-foreground">
                      Ask about your business
                    </p>
                    <p className="mx-auto max-w-64 text-xs">
                      Sales, forecasts, peak hours, stockouts, profit,
                      inventory, waste or expenses — I&apos;ll pull the numbers
                      for you.
                    </p>
                  </div>
                  <div className="scrollbar-none flex w-full max-w-md scroll-fade-x gap-2 overflow-x-auto overscroll-x-contain px-4">
                    {SUGGESTIONS.map((suggestion) => (
                      <Button
                        key={suggestion}
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        disabled={isStreaming}
                        onClick={() =>
                          void sendMessage(suggestion, { model, effort })
                        }
                      >
                        {suggestion}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((message) => (
                  <Turn key={message.id} message={message} />
                ))
              )}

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
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>

      <div className="border-t p-3">
        <InputGroup>
          <InputGroupTextarea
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
          />
          <InputGroupAddon align="block-end">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="ghost" size="sm" aria-label="Select model">
                    <span className="font-normal text-muted-foreground">
                      {MODELS.find((m) => m.value === model)?.label}
                    </span>
                    <ChevronDownIcon />
                  </Button>
                }
              />
              <DropdownMenuContent align="start" className="w-52">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Model</DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={model}
                    onValueChange={(value) =>
                      setModel(value as ChatModel)
                    }
                  >
                    {MODELS.map((m) => (
                      <DropdownMenuRadioItem
                        key={m.value}
                        value={m.value}
                        closeOnClick
                      >
                        <div className="flex flex-col">
                          <span>{m.label}</span>
                          <span className="text-xs text-muted-foreground">
                            {m.hint}
                          </span>
                        </div>
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="ghost" size="sm" aria-label="Select effort">
                    <span className="font-normal text-muted-foreground">
                      Effort: {effort}
                    </span>
                    <ChevronDownIcon />
                  </Button>
                }
              />
              <DropdownMenuContent align="start" className="w-40">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Reasoning effort</DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={effort}
                    onValueChange={(value) => setEffort(value as ChatEffort)}
                  >
                    {EFFORTS.map((e) => (
                      <DropdownMenuRadioItem
                        key={e.value}
                        value={e.value}
                        closeOnClick
                      >
                        {e.label}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            <span className="flex-1" />

            <InputGroupButton
              variant="default"
              size="icon-sm"
              onClick={submit}
              disabled={isStreaming || draft.trim() === ''}
              aria-label="Send message"
            >
              {isStreaming ? (
                <Loader2Icon className="animate-spin" />
              ) : (
                <ArrowUpIcon />
              )}
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
        <p className="mt-1.5 text-center text-[0.65rem] text-muted-foreground">
          Enter to send · Shift+Enter for a new line
        </p>
      </div>
    </div>
  )
}

function Turn({ message }: { message: ChatUiMessage }) {
  const isUser = message.role === 'user'

  if (isUser) {
    return (
      <MessageScrollerItem messageId={message.id} scrollAnchor>
        <Message align="end">
          <MessageContent>
            <Bubble align="end" variant="muted">
              <BubbleContent>{message.content}</BubbleContent>
            </Bubble>
          </MessageContent>
        </Message>
      </MessageScrollerItem>
    )
  }

  return (
    <MessageScrollerItem messageId={message.id}>
      <Message>
        <MessageAvatar>
          <BotIcon className="size-4 text-muted-foreground" />
        </MessageAvatar>
        <MessageContent className="gap-2">
          {message.content === '' ? (
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <Loader2Icon className="size-3.5 animate-spin" />
            </span>
          ) : (
            <Streamdown className="text-sm">{message.content}</Streamdown>
          )}
          {message.content !== '' && <CopyAction text={message.content} />}
        </MessageContent>
      </Message>
    </MessageScrollerItem>
  )
}

function CopyAction({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard denied: no feedback, the button simply does nothing.
    }
  }

  return (
    <MessageFooter>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={copied ? 'Copied' : 'Copy'}
        onClick={() => void copy()}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </Button>
    </MessageFooter>
  )
}

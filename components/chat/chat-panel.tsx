'use client'

import { useRef, useState } from 'react'
import { Streamdown } from 'streamdown'
import {
  ArrowUpIcon,
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  Loader2Icon,
  PaperclipIcon,
  ScanEyeIcon,
  XIcon,
} from 'lucide-react'
import { cn } from 'cn'
import { toast } from 'sonner'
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

const MAX_IMAGES = 4
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const IMAGE_MIME_PATTERN = /^data:image\/(?:png|jpeg|webp|gif);base64,/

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
  const [attachments, setAttachments] = useState<string[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)

  function submit() {
    if (isStreaming) return
    if (draft.trim() === '' && attachments.length === 0) return
    setDraft('')
    const images = attachments
    setAttachments([])
    void sendMessage(draft, { model, effort, images })
  }

  function pickFiles(files: FileList | null) {
    if (!files) return
    const accepted: File[] = []
    let rejected = 0
    for (const file of Array.from(files)) {
      if (attachments.length + accepted.length >= MAX_IMAGES) {
        rejected++
        continue
      }
      if (file.size > MAX_IMAGE_BYTES) {
        rejected++
        continue
      }
      accepted.push(file)
    }
    if (rejected > 0) {
      toast.error('Some files were not attached', {
        description: `Up to ${MAX_IMAGES} images, 5 MB each (PNG, JPEG, WebP, GIF).`,
      })
    }
    // File → data URL: the model and persistence both want base64.
    Promise.all(
      accepted.map(
        (file) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result as string)
            reader.onerror = () => reject(new Error('read failed'))
            reader.readAsDataURL(file)
          })
      )
    )
      .then((dataUrls) => {
        const valid = dataUrls.filter((url) => IMAGE_MIME_PATTERN.test(url))
        setAttachments((prev) => [...prev, ...valid].slice(0, MAX_IMAGES))
      })
      .catch(() => {
        toast.error('Could not read the selected image')
      })
  }

  const isVacant = messages.length === 0 && !isStreaming
  const hasAttachments = attachments.length > 0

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
              {isVacant ? (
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
        {isVacant && (
          <div className="scrollbar-none mb-2 flex scroll-fade-x gap-2 overflow-x-auto overscroll-x-contain">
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
        )}

        {hasAttachments && (
          <div className="mb-2 flex flex-wrap gap-2">
            {attachments.map((url, index) => (
              <div
                key={index}
                className="group/attachment relative size-16 overflow-hidden rounded-md border"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- data URL, not a remote image */}
                <img
                  src={url}
                  alt={`Attachment ${index + 1}`}
                  className="size-full object-cover"
                />
                <button
                  type="button"
                  className="absolute top-0.5 right-0.5 rounded-full bg-background/80 p-0.5 opacity-0 transition-opacity group-hover/attachment:opacity-100"
                  onClick={() =>
                    setAttachments((prev) =>
                      prev.filter((_, i) => i !== index)
                    )
                  }
                  aria-label={`Remove attachment ${index + 1}`}
                >
                  <XIcon className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}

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
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              className="hidden"
              onChange={(e) => {
                pickFiles(e.target.files)
                e.target.value = ''
              }}
              aria-label="Attach images"
            />
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={isStreaming || attachments.length >= MAX_IMAGES}
              aria-label="Attach images"
            >
              <PaperclipIcon />
            </Button>

            {hasAttachments ? (
              <Button
                variant="ghost"
                size="sm"
                disabled
                aria-label="Vision model will be used"
              >
                <ScanEyeIcon className="size-3.5" />
                <span className="font-normal text-muted-foreground">
                  vision
                </span>
              </Button>
            ) : (
              <>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="Select model"
                      >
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
                        onValueChange={(value) => setModel(value as ChatModel)}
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
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="Select effort"
                      >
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
                        onValueChange={(value) =>
                          setEffort(value as ChatEffort)
                        }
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
              </>
            )}

            <span className="flex-1" />

            <InputGroupButton
              variant="default"
              size="icon-sm"
              onClick={submit}
              disabled={
                isStreaming || (draft.trim() === '' && !hasAttachments)
              }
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
            {message.images && message.images.length > 0 && (
              <div className="flex max-w-[80%] flex-wrap justify-end gap-2">
                {message.images.map((url, index) => (
                  // eslint-disable-next-line @next/next/no-img-element -- data URL thumbnail
                  <img
                    key={index}
                    src={url}
                    alt={`Attached image ${index + 1}`}
                    className="size-20 rounded-md border object-cover"
                  />
                ))}
              </div>
            )}
            {message.content !== '' && (
              <Bubble align="end" variant="muted">
                <BubbleContent>{message.content}</BubbleContent>
              </Bubble>
            )}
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

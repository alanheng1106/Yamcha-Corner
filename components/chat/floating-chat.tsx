'use client'

import { useState } from 'react'
import { usePathname } from 'next/navigation'
import { MessagesSquareIcon, SparklesIcon, XIcon } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { ChatPanel } from '@/components/chat/chat-panel'
import { useChat } from '@/hooks/use-chat'
import { useLanguage } from '@/components/i18n/language-provider'

// Floating bottom-right chat bubble available on every dashboard page.
// Expands into a compact panel; the full /chat page offers the same
// assistant with conversation history.

export function FloatingChat() {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const chat = useChat()
  const { t } = useLanguage()

  if (pathname === '/chat' || pathname.startsWith('/chat/')) {
    return null
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex flex-col items-end justify-end p-4 sm:p-6">
      {open && (
        <div className="pointer-events-auto mb-3 flex h-[min(540px,70dvh)] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border bg-background shadow-lg">
          <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
            <SparklesIcon className="size-4 text-primary" />
            <div className="flex-1 text-sm font-semibold">{t('chat.assistant')}</div>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setOpen(false)}
              aria-label={t('chat.closeChat')}
            >
              <XIcon />
            </Button>
          </div>
          <ChatPanel className="min-h-0 flex-1 rounded-none border-0" chat={chat} />
        </div>
      )}

      <Button
        size="icon-lg"
        className={cn('pointer-events-auto rounded-full shadow-md')}
        onClick={() => setOpen((prev) => !prev)}
        aria-label={open ? t('chat.closeAssistant') : t('chat.openAssistant')}
        aria-expanded={open}
      >
        {open ? <XIcon /> : <MessagesSquareIcon />}
      </Button>
    </div>
  )
}

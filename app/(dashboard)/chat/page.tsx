'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { PlusIcon, Trash2Icon } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { ms as msLocale } from 'date-fns/locale'
import { toast } from 'sonner'
import { friendlyDbError } from '@/lib/friendly-errors'
import { cn } from 'cn'
import { createClient } from '@/lib/supabase/client'
import { useChat, type ChatConversation } from '@/hooks/use-chat'
import { ChatPanel } from '@/components/chat/chat-panel'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useLanguage } from '@/components/i18n/language-provider'

// Full-page chat: conversation history on the left (loaded straight from
// Supabase, RLS-scoped to the signed-in user) and the shared ChatPanel
// on the right.

export default function ChatPage() {
  const [conversations, setConversations] = useState<ChatConversation[] | null>(
    null
  )
  const supabase = useRef(createClient()).current
  const { t, locale } = useLanguage()
  const chat = useChat({
    onConversationCreated: (conversation) => {
      setConversations((prev) => [conversation, ...(prev ?? [])])
    },
  })

  const loadConversations = useCallback(async () => {
    const { data, error } = await supabase
      .from('chat_conversations')
      .select('id, title, updated_at')
      .order('updated_at', { ascending: false })
      .limit(50)
    if (error) {
      toast.error(t('chat.couldNotLoadHistory'), { description: friendlyDbError(error, 'Something went wrong. Please try again.') })
      setConversations([])
      return
    }
    setConversations(data ?? [])
  }, [supabase, t])

  useEffect(() => {
    void loadConversations()
  }, [loadConversations])

  async function deleteConversation(id: string) {
    const { error } = await supabase
      .from('chat_conversations')
      .delete()
      .eq('id', id)
    if (error) {
      toast.error(t('chat.couldNotDelete'), { description: friendlyDbError(error, 'Something went wrong. Please try again.') })
      return
    }
    setConversations((prev) => prev?.filter((c) => c.id !== id) ?? null)
    if (chat.conversationId === id) {
      chat.startNewConversation()
    }
    toast.success(t('chat.conversationDeleted'))
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        title={t('chat.title')}
        description={t('chat.description')}
      />
      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[280px_1fr]">
        <Card className="hidden min-h-0 lg:flex">
          <CardContent className="flex min-h-0 w-full flex-col gap-2 p-3">
            <Button
              variant="outline"
              className="w-full justify-start"
              onClick={chat.startNewConversation}
            >
              <PlusIcon data-icon="inline-start" />
              {t('chat.newChat')}
            </Button>
            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
              {conversations === null && (
                <div className="space-y-2 p-1">
                  <Skeleton className="h-9 w-full" />
                  <Skeleton className="h-9 w-full" />
                  <Skeleton className="h-9 w-3/4" />
                </div>
              )}
              {conversations?.length === 0 && (
                <p className="px-2 py-4 text-center text-xs text-muted-foreground">
                  {t('chat.noConversations')}
                </p>
              )}
              {conversations?.map((conversation) => (
                <div
                  key={conversation.id}
                  className={cn(
                    'group flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm',
                    chat.conversationId === conversation.id
                      ? 'bg-muted text-foreground'
                      : 'hover:bg-muted/50'
                  )}
                >
                  <button
                    className="flex-1 truncate text-left"
                    onClick={() => void chat.loadConversation(conversation.id)}
                  >
                    <span className="block truncate">{conversation.title}</span>
                    <span className="block text-[0.65rem] text-muted-foreground">
                      {formatDistanceToNow(new Date(conversation.updated_at), {
                        addSuffix: true,
                        locale: locale === 'ms' ? msLocale : undefined,
                      })}
                    </span>
                  </button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="opacity-0 transition-opacity group-hover:opacity-100"
                    onClick={() => void deleteConversation(conversation.id)}
                    aria-label={`${t('chat.deleteConversation')} "${conversation.title}"`}
                  >
                    <Trash2Icon />
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <ChatPanel className="min-h-[60vh] flex-1" chat={chat} />
      </div>
    </div>
  )
}

-- Chat attachments: images sent with user messages.
--
-- Stored as base64 data URLs in a jsonb array on the message row, so
-- history can render thumbnails without a Storage bucket. RLS is
-- unchanged (access still flows through conversation ownership).

alter table public.chat_messages
  add column if not exists attachments jsonb not null default '[]'::jsonb;

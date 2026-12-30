-- =========================================================
-- LazyBox: tables, security rules and server-side functions
--
-- Who can do what
--   Visitors (anon)      nothing at all. They talk to the Edge Functions,
--                        which check the input and use a server-side key.
--   Signed-in users      nothing, unless they are listed in admin_users.
--   Administrators       read everything, change an enquiry's status, add notes.
--   Edge Functions       call the server functions at the end of this file.
-- =========================================================

-- ---------- Administrators ----------
-- The allowlist. Rows are added by hand in the Supabase SQL editor (see README);
-- nothing on the website can add one.
create table public.admin_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Is the person making this request an administrator?
-- "security definer" lets it read admin_users and auth.mfa_factors, which nobody else can.
-- An administrator who has set up a second sign-in step must have completed it ("aal2"):
-- the password alone then opens nothing. Every rule and function below relies on this.
create function public.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.admin_users where user_id = (select auth.uid()))
    and (coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors where user_id = (select auth.uid()) and status = 'verified'));
$$;

-- ---------- Conversations with the assistant ----------
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null,                    -- the visitor's browser holds the matching secret
  status text not null default 'open' check (status in ('open', 'ready', 'enquiry')),
  brief jsonb not null default '{}'::jsonb,    -- project details collected so far
  page text,
  message_count integer not null default 0,    -- visitor messages only
  started_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);
create index conversations_last_message_idx on public.conversations (last_message_at desc);

create table public.conversation_messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  role text not null check (role in ('visitor', 'assistant')),
  content text not null check (char_length(content) between 1 and 8000),
  created_at timestamptz not null default now()
);
create index conversation_messages_conversation_idx on public.conversation_messages (conversation_id, id);

-- ---------- Enquiries ----------
create table public.enquiries (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('form', 'chat')),
  conversation_id uuid unique references public.conversations (id) on delete set null,
  full_name text not null check (char_length(full_name) between 2 and 100),
  email text not null check (char_length(email) <= 150 and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$'),
  whatsapp text check (whatsapp ~ '^\+?[0-9]{7,15}$'),
  company text check (char_length(company) <= 120),
  service text not null check (char_length(service) <= 80),
  website_url text check (char_length(website_url) <= 300 and website_url ~* '^https?://'),
  platform text check (char_length(platform) <= 60),
  budget text check (char_length(budget) <= 80),
  timeline text check (char_length(timeline) <= 120),
  description text not null check (char_length(description) between 20 and 4000),
  chat_brief jsonb,                            -- copied from the conversation by the server
  -- Worked out by the server when the enquiry arrived: the offer that was running, and the prices
  -- of what was chosen on the pricing page. Never taken from the browser.
  estimate jsonb,
  status text not null default 'new' check (status in ('new', 'reviewing', 'contacted', 'quoted', 'won', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index enquiries_created_idx on public.enquiries (created_at desc);
create index enquiries_status_idx on public.enquiries (status, created_at desc);

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); return new; end; $$;
create trigger enquiries_touch before update on public.enquiries
  for each row execute function public.touch_updated_at();

create table public.enquiry_notes (
  id bigint generated always as identity primary key,
  enquiry_id uuid not null references public.enquiries (id) on delete cascade,
  author_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index enquiry_notes_enquiry_idx on public.enquiry_notes (enquiry_id, id);

-- ---------- Visitor activity ----------
-- No IP address, no name, no location. visitor_hash is made on the server from a
-- secret and changes every month, so it can't be followed from one month to the next.
create table public.analytics_events (
  id bigint generated always as identity primary key,
  event text not null check (event in (
    'page_view', 'service_viewed', 'project_opened', 'pricing_viewed', 'contact_opened',
    'platforms_viewed', 'enquiry_started', 'enquiry_submitted',
    'chat_opened', 'chat_started', 'chat_completed')),
  path text not null check (char_length(path) <= 120),
  label text check (char_length(label) <= 80),
  referrer_host text check (char_length(referrer_host) <= 120),
  device text not null check (device in ('phone', 'tablet', 'desktop')),
  visitor_hash text not null,
  created_at timestamptz not null default now()
);
create index analytics_events_created_idx on public.analytics_events (created_at desc);
create index analytics_events_event_idx on public.analytics_events (event, created_at desc);

-- ---------- Request limits ----------
create table public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 1,
  primary key (key, window_start)
);

-- =========================================================
-- Row Level Security
-- Supabase gives new tables to anon and authenticated by default,
-- so take everything away first, then hand back only what's needed.
-- =========================================================
alter table public.admin_users enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_messages enable row level security;
alter table public.enquiries enable row level security;
alter table public.enquiry_notes enable row level security;
alter table public.analytics_events enable row level security;
alter table public.rate_limits enable row level security;

revoke all on public.admin_users, public.conversations, public.conversation_messages, public.enquiries,
  public.enquiry_notes, public.analytics_events, public.rate_limits from anon, authenticated;

-- token_hash is left out: administrators have no use for it
grant select (id, status, brief, page, message_count, started_at, last_message_at) on public.conversations to authenticated;
grant select on public.conversation_messages, public.enquiries, public.enquiry_notes, public.analytics_events to authenticated;
grant update (status) on public.enquiries to authenticated;
grant insert (enquiry_id, body) on public.enquiry_notes to authenticated;

create policy "Administrators read conversations" on public.conversations
  for select to authenticated using ((select public.is_admin()));
create policy "Administrators read messages" on public.conversation_messages
  for select to authenticated using ((select public.is_admin()));
create policy "Administrators read enquiries" on public.enquiries
  for select to authenticated using ((select public.is_admin()));
create policy "Administrators update enquiries" on public.enquiries
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "Administrators read notes" on public.enquiry_notes
  for select to authenticated using ((select public.is_admin()));
create policy "Administrators add notes" on public.enquiry_notes
  for insert to authenticated with check ((select public.is_admin()) and author_id = (select auth.uid()));
create policy "Administrators read activity" on public.analytics_events
  for select to authenticated using ((select public.is_admin()));
-- admin_users and rate_limits have no policy: only the server can reach them.

-- =========================================================
-- Dashboard numbers. Runs with the caller's own permissions,
-- and refuses anyone who is not an administrator.
-- =========================================================
create function public.admin_overview(p_days integer default 30) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 1), 366);
  v_from timestamptz := (date_trunc('day', now() at time zone 'utc') - make_interval(days => v_days - 1)) at time zone 'utc';
begin
  if not public.is_admin() then
    raise exception 'Not an administrator' using errcode = '42501';
  end if;
  return (
    with ev as materialized (
      select event, path, label, referrer_host, device, visitor_hash, created_at,
        (created_at at time zone 'utc')::date as day
      from public.analytics_events where created_at >= v_from
    ),
    pv as (select * from ev where event = 'page_view'),
    days as (select generate_series(v_from at time zone 'utc', now() at time zone 'utc', interval '1 day')::date as day)
    select jsonb_build_object(
      'days', v_days,
      'page_views', (select count(*) from pv),
      'visitors', (select count(distinct (day, visitor_hash)) from pv),
      'unique_visitors', (select count(distinct visitor_hash) from pv),
      'enquiries', (select count(*) from public.enquiries where created_at >= v_from),
      'chat_enquiries', (select count(*) from public.enquiries where created_at >= v_from and source = 'chat'),
      'conversations', (select count(*) from public.conversations where started_at >= v_from),
      'by_day', (select jsonb_agg(jsonb_build_object('day', d.day, 'views', coalesce(x.views, 0), 'visitors', coalesce(x.visitors, 0)) order by d.day)
        from days d left join (select day, count(*) as views, count(distinct visitor_hash) as visitors from pv group by day) x using (day)),
      'pages', (select coalesce(jsonb_agg(t order by t.count desc, t.name), '[]') from (select path as name, count(*) from pv group by path order by 2 desc, 1 limit 10) t),
      'devices', (select coalesce(jsonb_agg(t order by t.count desc, t.name), '[]') from (select device as name, count(*) from pv group by device) t),
      'referrers', (select coalesce(jsonb_agg(t order by t.count desc, t.name), '[]') from (select coalesce(referrer_host, 'Direct or unknown') as name, count(*) from pv group by 1 order by 2 desc, 1 limit 10) t),
      'events', (select coalesce(jsonb_agg(t order by t.count desc, t.name), '[]') from (select event as name, count(*) from ev where event <> 'page_view' group by event) t),
      'recent', (select coalesce(jsonb_agg(t order by t.created_at desc), '[]') from (select event, path, label, device, created_at from ev order by created_at desc limit 20) t)
    )
  );
end;
$$;

-- =========================================================
-- Server functions, for the Edge Functions only
-- =========================================================

-- Counts a request. Returns false once the limit for this time window is passed.
create function public.within_limit(p_key text, p_limit integer, p_window_seconds integer) returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits integer;
begin
  insert into public.rate_limits as r (key, window_start) values (p_key, v_start)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning r.hits into v_hits;
  return v_hits <= p_limit;
end;
$$;

-- Returns the conversation and its latest messages, or null when the id and secret don't match.
create function public.chat_context(p_id uuid, p_token_hash text) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'status', c.status, 'brief', c.brief, 'message_count', c.message_count,
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('role', m.role, 'content', m.content) order by m.id), '[]')
      from (select id, role, content from public.conversation_messages where conversation_id = c.id order by id desc limit 60) m))
  from public.conversations c where c.id = p_id and c.token_hash = p_token_hash;
$$;

-- Saves one question and its answer together. Creates the conversation on the first turn,
-- so failed requests leave nothing behind.
create function public.save_chat_turn(p_id uuid, p_token_hash text, p_visitor text, p_assistant text, p_brief jsonb, p_ready boolean, p_page text)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  insert into public.conversations as c (id, token_hash, brief, status, page, message_count)
  values (p_id, p_token_hash, p_brief, case when p_ready then 'ready' else 'open' end, left(p_page, 120), 1)
  on conflict (id) do update set
    brief = excluded.brief,
    status = case when c.status = 'enquiry' then c.status else excluded.status end,
    message_count = c.message_count + 1,
    last_message_at = now()
  where c.token_hash = excluded.token_hash;
  if not found then
    raise exception 'Conversation does not match' using errcode = '42501';
  end if;
  insert into public.conversation_messages (conversation_id, role, content)
  values (p_id, 'visitor', p_visitor), (p_id, 'assistant', p_assistant);
end;
$$;

-- Stores an enquiry. When it comes from the chat, the project details are read
-- from the saved conversation and never from the browser.
create function public.create_enquiry(p jsonb, p_conversation uuid default null, p_token_hash text default null) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_brief jsonb;
  v_id uuid;
begin
  if p_conversation is not null then
    select brief into v_brief from public.conversations
      where id = p_conversation and token_hash = p_token_hash for update;
    if not found then
      raise exception 'Conversation does not match' using errcode = '42501';
    end if;
    -- Pressing the button twice must not create two enquiries
    select id into v_id from public.enquiries where conversation_id = p_conversation;
    if found then return v_id; end if;
  end if;

  insert into public.enquiries (source, conversation_id, full_name, email, whatsapp, company, service, website_url, platform, budget, timeline, description, chat_brief, estimate)
  values (case when p_conversation is null then 'form' else 'chat' end, p_conversation,
    p ->> 'full_name', p ->> 'email', nullif(p ->> 'whatsapp', ''), nullif(p ->> 'company', ''), p ->> 'service', nullif(p ->> 'website_url', ''),
    nullif(p ->> 'platform', ''), nullif(p ->> 'budget', ''), nullif(p ->> 'timeline', ''), p ->> 'description', v_brief, p -> 'estimate')
  returning id into v_id;

  if p_conversation is not null then
    update public.conversations set status = 'enquiry' where id = p_conversation;
  end if;
  return v_id;
end;
$$;

create function public.record_event(p_event text, p_path text, p_label text, p_referrer text, p_device text, p_visitor text) returns void
language sql security invoker set search_path = ''
as $$
  insert into public.analytics_events (event, path, label, referrer_host, device, visitor_hash)
  values (p_event, p_path, nullif(p_label, ''), nullif(p_referrer, ''), p_device, p_visitor);
$$;

-- Deletes what the privacy page says is deleted. Run daily by the next migration.
create function public.purge_old_data() returns void
language sql security invoker set search_path = ''
as $$
  delete from public.rate_limits where window_start < now() - interval '2 days';
  delete from public.conversations where status <> 'enquiry' and last_message_at < now() - interval '90 days';
  delete from public.analytics_events where created_at < now() - interval '13 months';
$$;

-- Functions are open to everyone by default: close them, then open one by one.
revoke execute on function public.is_admin(), public.touch_updated_at(), public.admin_overview(integer),
  public.within_limit(text, integer, integer), public.chat_context(uuid, text),
  public.save_chat_turn(uuid, text, text, text, jsonb, boolean, text), public.create_enquiry(jsonb, uuid, text),
  public.record_event(text, text, text, text, text, text), public.purge_old_data() from public, anon, authenticated;
grant execute on function public.is_admin(), public.admin_overview(integer) to authenticated;

grant select, insert, update, delete on public.conversations, public.conversation_messages, public.enquiries,
  public.enquiry_notes, public.analytics_events, public.rate_limits to service_role;
grant execute on function public.within_limit(text, integer, integer), public.chat_context(uuid, text),
  public.save_chat_turn(uuid, text, text, text, jsonb, boolean, text), public.create_enquiry(jsonb, uuid, text),
  public.record_event(text, text, text, text, text, text), public.purge_old_data() to service_role;

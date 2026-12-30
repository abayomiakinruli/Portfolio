-- =========================================================
-- LazyBox: meeting bookings
--
-- Who can do what (same idea as the first migration)
--   Visitors             nothing directly. The "meetings" Edge Function checks the
--                        input and calls the server functions below.
--   Administrators       read meetings and emails, edit hours, blocked times, meeting
--                        types and settings, add notes.
--   Status changes       go through the "meetings-admin" Edge Function, so that the
--                        calendar and the visitor's email always follow.
--
-- All times are stored as exact moments (timestamptz). Weekly hours are wall-clock times
-- in the team's time zone, so they stay right when the clocks change.
-- =========================================================

-- ---------- Settings: exactly one row ----------
create table public.meeting_settings (
  id boolean primary key default true check (id),
  time_zone text not null default 'Africa/Lagos',
  accepting boolean not null default true,                 -- switch bookings off without losing the hours
  min_notice_hours integer not null default 12 check (min_notice_hours between 0 and 336),
  horizon_days integer not null default 30 check (horizon_days between 1 and 60),
  buffer_minutes integer not null default 10 check (buffer_minutes between 0 and 120), -- free time around each meeting
  step_minutes integer not null default 30 check (step_minutes in (10, 15, 20, 30, 60)),
  last_job_run timestamptz                                 -- shows that reminders are really running
);
insert into public.meeting_settings default values;

create function public.check_time_zone() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.time_zone) then
    raise exception 'Unknown time zone' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger meeting_settings_zone before insert or update on public.meeting_settings
  for each row execute function public.check_time_zone();

create table public.meeting_types (
  id text primary key,
  name text not null check (char_length(name) between 3 and 60),
  minutes integer not null check (minutes between 10 and 180), -- the time kept free in the calendar
  needs_approval boolean not null default false,
  active boolean not null default true,
  position integer not null default 0
);
insert into public.meeting_types (id, name, minutes, needs_approval, position) values
  ('discovery', 'Discovery Meeting', 20, false, 1),
  ('consultation', 'Project Consultation', 30, false, 2),
  ('technical', 'Technical Consultation', 60, true, 3);

-- No hours are filled in: nobody can book until an administrator adds real ones.
create table public.meeting_hours (
  id bigint generated always as identity primary key,
  weekday integer not null check (weekday between 0 and 6), -- 0 = Sunday
  opens time not null,
  closes time not null,
  check (closes > opens),
  unique (weekday, opens)
);

create table public.meeting_blocks (
  id bigint generated always as identity primary key,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text check (char_length(reason) <= 200),
  check (ends_at > starts_at)
);

-- ---------- Meetings ----------
create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  type_id text not null references public.meeting_types (id),
  status text not null check (status in ('pending', 'confirmed', 'completed', 'cancelled', 'rejected')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  full_name text not null check (char_length(full_name) between 2 and 100),
  email text not null check (char_length(email) <= 150 and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$'),
  whatsapp text check (whatsapp ~ '^\+?[0-9]{7,15}$'),
  topic text not null check (char_length(topic) between 10 and 1500),
  time_zone text not null check (char_length(time_zone) <= 60),       -- the visitor's
  language text not null default 'en' check (language ~ '^[a-z]{2,3}(-[A-Za-z]{2,4})?$'), -- for emails
  request_id uuid unique,                                              -- a repeated request gets the same booking
  -- Part of the secret in the private link. It goes up when the meeting is moved, cancelled or
  -- declined, so links that were sent before stop working.
  link_version integer not null default 1,
  change_id uuid,                                                      -- the visitor's last change, so that it can be repeated safely
  fee text check (char_length(fee) <= 200),                            -- agreed fee, if any
  meeting_link text check (char_length(meeting_link) <= 500 and meeting_link ~* '^https://'),
  -- none: nothing to do. waiting: the calendar must still be brought up to date. This is set in
  -- the same step as the change itself, so a crash or an outage can't leave a silent difference.
  calendar_status text not null default 'none' check (calendar_status in ('none', 'waiting', 'synced', 'failed')),
  calendar_version integer not null default 1,                         -- goes up with every change
  calendar_tried_at timestamptz,
  calendar_checked boolean not null default true,                      -- false: Google could not be asked
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  -- The last word on double bookings: the database refuses overlapping meetings,
  -- even when two people press the button at the same moment.
  constraint meetings_no_overlap exclude using gist (tstzrange(starts_at, ends_at) with &&)
    where (status in ('pending', 'confirmed'))
);
create index meetings_starts_idx on public.meetings (starts_at);
create index meetings_email_idx on public.meetings (lower(email));
create trigger meetings_touch before update on public.meetings
  for each row execute function public.touch_updated_at();

create table public.meeting_notes (
  id bigint generated always as identity primary key,
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  author_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index meeting_notes_meeting_idx on public.meeting_notes (meeting_id, id);

-- Every email about a meeting. Written in the same step as the change it reports, sent by
-- the Edge Functions, and tried again when sending fails.
create table public.meeting_emails (
  id bigint generated always as identity primary key,
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  kind text not null check (kind in ('received', 'confirmed', 'rejected', 'rescheduled', 'cancelled', 'reminder', 'team')),
  for_start timestamptz not null,     -- a reminder for an old time is dropped
  message text check (char_length(message) <= 1000),
  send_after timestamptz not null default now(),
  status text not null default 'waiting' check (status in ('waiting', 'sending', 'sent', 'failed', 'dropped')),
  attempts integer not null default 0,
  claimed_at timestamptz,
  sent_at timestamptz,
  error text check (char_length(error) <= 200),
  created_at timestamptz not null default now()
);
create index meeting_emails_due_idx on public.meeting_emails (send_after) where status in ('waiting', 'sending');
create index meeting_emails_meeting_idx on public.meeting_emails (meeting_id, id);

-- =========================================================
-- Row Level Security: take everything away, then give back what's needed
-- =========================================================
alter table public.meeting_settings enable row level security;
alter table public.meeting_types enable row level security;
alter table public.meeting_hours enable row level security;
alter table public.meeting_blocks enable row level security;
alter table public.meetings enable row level security;
alter table public.meeting_notes enable row level security;
alter table public.meeting_emails enable row level security;

revoke all on public.meeting_settings, public.meeting_types, public.meeting_hours, public.meeting_blocks,
  public.meetings, public.meeting_notes, public.meeting_emails from anon, authenticated;

grant select on public.meeting_settings, public.meeting_types, public.meeting_hours, public.meeting_blocks,
  public.meetings, public.meeting_notes, public.meeting_emails to authenticated;
grant update (time_zone, accepting, min_notice_hours, horizon_days, buffer_minutes, step_minutes) on public.meeting_settings to authenticated;
grant update (minutes, needs_approval, active) on public.meeting_types to authenticated;
grant insert (weekday, opens, closes), delete on public.meeting_hours to authenticated;
grant insert (starts_at, ends_at, reason), delete on public.meeting_blocks to authenticated;
grant insert (meeting_id, body) on public.meeting_notes to authenticated;

create policy "Administrators read settings" on public.meeting_settings for select to authenticated using ((select public.is_admin()));
create policy "Administrators change settings" on public.meeting_settings for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "Administrators read types" on public.meeting_types for select to authenticated using ((select public.is_admin()));
create policy "Administrators change types" on public.meeting_types for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "Administrators read hours" on public.meeting_hours for select to authenticated using ((select public.is_admin()));
create policy "Administrators add hours" on public.meeting_hours for insert to authenticated with check ((select public.is_admin()));
create policy "Administrators remove hours" on public.meeting_hours for delete to authenticated using ((select public.is_admin()));
create policy "Administrators read blocks" on public.meeting_blocks for select to authenticated using ((select public.is_admin()));
create policy "Administrators add blocks" on public.meeting_blocks for insert to authenticated with check ((select public.is_admin()));
create policy "Administrators remove blocks" on public.meeting_blocks for delete to authenticated using ((select public.is_admin()));
create policy "Administrators read meetings" on public.meetings for select to authenticated using ((select public.is_admin()));
create policy "Administrators read meeting notes" on public.meeting_notes for select to authenticated using ((select public.is_admin()));
create policy "Administrators add meeting notes" on public.meeting_notes for insert to authenticated with check ((select public.is_admin()) and author_id = (select auth.uid()));
create policy "Administrators read meeting emails" on public.meeting_emails for select to authenticated using ((select public.is_admin()));

-- =========================================================
-- Server functions, for the Edge Functions only
-- =========================================================

-- Free times for one meeting type: inside the weekly hours, not blocked, not too soon or
-- too far away, and clear of other meetings. p_ignore leaves out the meeting being moved.
create function public.open_slots(p_type text, p_ignore uuid default null) returns setof timestamptz
language sql stable security invoker set search_path = ''
as $$
  select distinct slot.starts
  from public.meeting_settings s
  join public.meeting_types t on t.id = p_type and t.active
  cross join lateral generate_series(0, s.horizon_days + 1) as d(n)
  cross join lateral (select ((now() at time zone s.time_zone)::date + d.n) as day) dd
  join public.meeting_hours h on h.weekday = extract(dow from dd.day)
  cross join lateral generate_series(dd.day + h.opens, dd.day + h.closes - make_interval(mins => t.minutes), make_interval(mins => s.step_minutes)) as w(wall)
  cross join lateral (select w.wall at time zone s.time_zone as starts) slot
  where s.accepting
    and slot.starts >= now() + make_interval(hours => s.min_notice_hours)
    and slot.starts <= now() + make_interval(days => s.horizon_days)
    and not exists (select 1 from public.meeting_blocks b
      where b.starts_at < slot.starts + make_interval(mins => t.minutes) and b.ends_at > slot.starts)
    and not exists (select 1 from public.meetings m
      where m.status in ('pending', 'confirmed') and m.id is distinct from p_ignore
        and m.starts_at < slot.starts + make_interval(mins => t.minutes + s.buffer_minutes)
        and m.ends_at + make_interval(mins => s.buffer_minutes) > slot.starts)
  order by 1;
$$;

create function public.meeting_options() returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'accepting', s.accepting and exists (select 1 from public.meeting_hours),
    'time_zone', s.time_zone,
    'types', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'minutes', minutes, 'needs_approval', needs_approval) order by position)
      from public.meeting_types where active))
  from public.meeting_settings s;
$$;

-- Puts the emails for a change in line. Reminders go out a day and an hour before.
-- Older emails to the visitor that were not sent yet are dropped: they would be out of date.
create function public.queue_meeting_emails(p_meeting public.meetings, p_kind text, p_message text default null, p_team boolean default false) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  update public.meeting_emails set status = 'dropped' where meeting_id = p_meeting.id and kind <> 'team' and status = 'waiting';
  insert into public.meeting_emails (meeting_id, kind, for_start, message) values (p_meeting.id, p_kind, p_meeting.starts_at, nullif(p_message, ''));
  if p_team then
    insert into public.meeting_emails (meeting_id, kind, for_start, message) values (p_meeting.id, 'team', p_meeting.starts_at, p_kind);
  end if;
  if p_meeting.status = 'confirmed' then
    insert into public.meeting_emails (meeting_id, kind, for_start, send_after)
    select p_meeting.id, 'reminder', p_meeting.starts_at, p_meeting.starts_at - make_interval(hours => h)
    from unnest(array[24, 1]) h where p_meeting.starts_at - make_interval(hours => h) > now() + interval '2 hours'
      or (h = 1 and p_meeting.starts_at > now() + interval '90 minutes');
  end if;
end;
$$;

-- The same request again, for example after a lost connection: the booking it already made.
-- Only for an hour, and only with the same random request id and email address.
create function public.repeated_booking(p_request uuid, p_email text) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select coalesce((select to_jsonb(m) from public.meetings m
    where m.request_id = p_request and lower(m.email) = lower(p_email) and m.created_at > now() - interval '1 hour'),
    case when exists (select 1 from public.meetings where request_id = p_request) then jsonb_build_object('error', 'slot_taken') end);
$$;

-- Books a free time. Returns the meeting, or {"error": "slot_taken" | "too_many_meetings"}.
-- p_checked is false when Google Calendar is connected but could not be asked: the meeting
-- then waits for a person instead of being confirmed.
create function public.book_meeting(p jsonb, p_checked boolean) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_start timestamptz := (p ->> 'starts_at')::timestamptz;
  v_type public.meeting_types;
  v_row public.meetings;
begin
  perform pg_advisory_xact_lock(hashtext('lazybox-meetings')); -- one booking at a time
  if exists (select 1 from public.meetings where request_id = (p ->> 'request_id')::uuid) then
    return public.repeated_booking((p ->> 'request_id')::uuid, p ->> 'email');
  end if;
  if not exists (select 1 from public.open_slots(p ->> 'type_id') s where s = v_start) then
    return jsonb_build_object('error', 'slot_taken');
  end if;
  if (select count(*) from public.meetings where lower(email) = lower(p ->> 'email') and status in ('pending', 'confirmed') and starts_at > now()) >= 3
    -- also counts cancelled ones, so that nobody can fill another person's inbox
    or (select count(*) from public.meetings where lower(email) = lower(p ->> 'email') and created_at > now() - interval '1 day') >= 5 then
    return jsonb_build_object('error', 'too_many_meetings');
  end if;
  select * into v_type from public.meeting_types where id = p ->> 'type_id';
  insert into public.meetings (type_id, status, starts_at, ends_at, full_name, email, whatsapp, topic, time_zone, language, request_id, calendar_checked, calendar_status)
  values (v_type.id, case when v_type.needs_approval or not p_checked then 'pending' else 'confirmed' end,
    v_start, v_start + make_interval(mins => v_type.minutes), p ->> 'full_name', p ->> 'email', nullif(p ->> 'whatsapp', ''),
    p ->> 'topic', p ->> 'time_zone', coalesce(p ->> 'language', 'en'), (p ->> 'request_id')::uuid, p_checked,
    case when v_type.needs_approval or not p_checked then 'none' else 'waiting' end)
  returning * into v_row;
  perform public.queue_meeting_emails(v_row, case when v_row.status = 'pending' then 'received' else 'confirmed' end, null, true);
  return to_jsonb(v_row);
exception when exclusion_violation then
  return jsonb_build_object('error', 'slot_taken');
end;
$$;

create function public.get_meeting(p_id uuid) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select to_jsonb(m) || jsonb_build_object('type_name', t.name) from public.meetings m join public.meeting_types t on t.id = m.type_id where m.id = p_id;
$$;

-- Every change after booking. p_by is 'visitor' or 'admin'. A visitor may only cancel, or
-- move to a time that open_slots offers; an administrator may pick any free time. p_force is an
-- administrator's "yes" to a time that is blocked in the dashboard.
create function public.change_meeting(p_id uuid, p_action text, p_by text, p_start timestamptz default null, p_minutes integer default null,
  p_message text default null, p_fee text default null, p_checked boolean default true, p_force boolean default false, p_change uuid default null) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  m public.meetings;
  v_open boolean;
  v_approval boolean;
begin
  perform pg_advisory_xact_lock(hashtext('lazybox-meetings'));
  select * into m from public.meetings where id = p_id for update;
  if not found then return jsonb_build_object('error', 'meeting_not_found'); end if;
  v_open := m.status in ('pending', 'confirmed');
  if p_by = 'visitor' and p_action = 'reschedule' and (select count(*) from public.meeting_emails
    where meeting_id = p_id and kind in ('received', 'rescheduled') and created_at > now() - interval '1 day') >= 6 then
    return jsonb_build_object('error', 'too_many_requests');
  end if;

  if p_action = 'confirm' and p_by = 'admin' then
    if m.status <> 'pending' or m.starts_at <= now() then return jsonb_build_object('error', 'not_possible'); end if;
    update public.meetings set status = 'confirmed', fee = nullif(p_fee, ''), calendar_status = 'waiting', calendar_version = calendar_version + 1 where id = p_id returning * into m;
    perform public.queue_meeting_emails(m, 'confirmed', p_message);
  elsif p_action = 'reject' and p_by = 'admin' then
    if m.status <> 'pending' then return jsonb_build_object('error', 'not_possible'); end if;
    update public.meetings set status = 'rejected', link_version = link_version + 1, change_id = null, calendar_status = case calendar_status when 'none' then 'none' else 'waiting' end, calendar_version = calendar_version + 1 where id = p_id returning * into m;
    perform public.queue_meeting_emails(m, 'rejected', p_message);
  elsif p_action = 'complete' and p_by = 'admin' then
    if m.status <> 'confirmed' or m.starts_at > now() then return jsonb_build_object('error', 'not_possible'); end if;
    update public.meetings set status = 'completed' where id = p_id returning * into m;
    update public.meeting_emails set status = 'dropped' where meeting_id = p_id and kind = 'reminder' and status = 'waiting';
  elsif p_action = 'cancel' then
    if not v_open or (p_by = 'visitor' and m.starts_at <= now()) then return jsonb_build_object('error', 'not_possible'); end if;
    update public.meetings set status = 'cancelled', link_version = link_version + 1, change_id = p_change, calendar_status = case calendar_status when 'none' then 'none' else 'waiting' end, calendar_version = calendar_version + 1 where id = p_id returning * into m;
    perform public.queue_meeting_emails(m, 'cancelled', p_message, p_by = 'visitor');
  elsif p_action = 'reschedule' then
    if not v_open or p_start is null or p_start <= now() or (p_by = 'visitor' and m.starts_at <= now()) then
      return jsonb_build_object('error', 'not_possible');
    end if;
    if p_by = 'visitor' and not exists (select 1 from public.open_slots(m.type_id, m.id) s where s = p_start) then
      return jsonb_build_object('error', 'slot_taken');
    end if;
    if p_by = 'admin' and not p_force and exists (select 1 from public.meeting_blocks b
      where b.ends_at > p_start and b.starts_at < p_start + case when p_minutes between 10 and 180 then make_interval(mins => p_minutes) else m.ends_at - m.starts_at end) then
      return jsonb_build_object('error', 'time_blocked');
    end if;
    select needs_approval into v_approval from public.meeting_types where id = m.type_id;
    update public.meetings set
      starts_at = p_start,
      link_version = link_version + 1, change_id = p_change,
      ends_at = p_start + case when p_by = 'admin' and p_minutes between 10 and 180 then make_interval(mins => p_minutes)
        when p_by = 'visitor' then make_interval(mins => (select minutes from public.meeting_types where id = m.type_id))
        else m.ends_at - m.starts_at end,
      -- An administrator's new time is confirmed. A visitor's may need approval again.
      status = case when p_by = 'admin' then 'confirmed' when v_approval or not p_checked then 'pending' else m.status end,
      calendar_checked = p_checked,
      -- A request that never reached the calendar only goes there once it is confirmed
      calendar_status = case when calendar_status = 'none' and p_by <> 'admin' and (v_approval or not p_checked or m.status = 'pending') then 'none' else 'waiting' end,
      calendar_version = calendar_version + 1
    where id = p_id returning * into m;
    perform public.queue_meeting_emails(m, case when m.status = 'pending' then 'received' else 'rescheduled' end, p_message, p_by = 'visitor');
  else
    return jsonb_build_object('error', 'not_possible');
  end if;
  return public.get_meeting(p_id);
exception when exclusion_violation then
  return jsonb_build_object('error', 'slot_taken');
end;
$$;

-- Saves what the calendar did. Returns false when the meeting was changed in the meantime:
-- then the calendar may show the older state and has to be brought up to date again.
create function public.save_meeting_calendar(p_id uuid, p_version integer, p_status text, p_link text) returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
  v_current boolean;
begin
  update public.meetings set
    calendar_status = case when calendar_version = p_version then p_status else 'waiting' end,
    calendar_tried_at = now(),
    -- a link that a person typed in stays
    meeting_link = case when meeting_link is null or meeting_link like 'https://meet.google.com/%' then coalesce(p_link, meeting_link) else meeting_link end
  where id = p_id returning calendar_version = p_version into v_current;
  return coalesce(v_current, true);
end;
$$;

create function public.set_meeting_link(p_id uuid, p_link text) returns void
language sql security invoker set search_path = ''
as $$
  update public.meetings set meeting_link = p_link where id = p_id;
$$;

-- Hands out emails that are due, each to one sender only. An email that was being sent when
-- a function stopped becomes available again after five minutes.
create function public.claim_meeting_emails(p_meeting uuid default null) returns setof jsonb
language plpgsql security invoker set search_path = ''
as $$
begin
  update public.meeting_emails e set status = 'dropped' from public.meetings m
  where m.id = e.meeting_id and e.status in ('waiting', 'sending') and (
    (e.kind = 'reminder' and (m.status <> 'confirmed' or m.starts_at <> e.for_start or m.starts_at <= now()))
    or (e.kind <> 'reminder' and e.created_at < now() - interval '24 hours') -- too old to be useful
    -- overtaken by a newer email, such as "confirmed" after the meeting was cancelled
    or (e.kind not in ('team', 'reminder') and exists (select 1 from public.meeting_emails n
      where n.meeting_id = e.meeting_id and n.id > e.id and n.kind not in ('team', 'reminder')))
    -- two reminders due at once, after the job was down for a while
    or (e.kind = 'reminder' and exists (select 1 from public.meeting_emails n
      where n.meeting_id = e.meeting_id and n.id > e.id and n.kind = 'reminder' and n.status = 'waiting' and n.send_after <= now())));
  return query
  with due as (
    select id from public.meeting_emails
    where (status = 'waiting' or (status = 'sending' and claimed_at < now() - interval '5 minutes'))
      and send_after <= now() and (p_meeting is null or meeting_id = p_meeting)
    order by id limit 20 for update skip locked
  ), taken as (
    update public.meeting_emails e set status = 'sending', claimed_at = now(), attempts = e.attempts + 1
    from due where e.id = due.id returning e.*
  )
  select jsonb_build_object('id', x.id, 'kind', x.kind, 'message', x.message, 'attempts', x.attempts, 'created_at', x.created_at, 'meeting', public.get_meeting(x.meeting_id)) from taken x order by x.id;
end;
$$;

create function public.finish_meeting_email(p_id bigint, p_error text) returns void
language sql security invoker set search_path = ''
as $$
  update public.meeting_emails set
    status = case when p_error is null then 'sent' when p_error = 'no_team_address' then 'dropped' when attempts >= 5 then 'failed' else 'waiting' end,
    sent_at = case when p_error is null then now() end,
    send_after = case when p_error is null then send_after else now() + make_interval(mins => 5 * attempts) end,
    error = left(p_error, 200)
  where id = p_id and status = 'sending';
$$;

-- Did the email service accept the latest email to the visitor? Reminders don't count.
create function public.meeting_emailed(p_id uuid) returns boolean
language sql stable security invoker set search_path = ''
as $$
  select coalesce((select status = 'sent' from public.meeting_emails
    where meeting_id = p_id and kind not in ('team', 'reminder') order by id desc limit 1), false);
$$;

-- Sends the visitor the details again, for example after a joining link was added
create function public.resend_meeting_details(p_id uuid) returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
  m public.meetings;
begin
  select * into m from public.meetings where id = p_id and status = 'confirmed' and starts_at > now() for update;
  if not found then return false; end if;
  -- An email that is still in line already gets the newest details
  update public.meeting_emails set send_after = now() where meeting_id = p_id and kind in ('confirmed', 'rescheduled') and status = 'waiting';
  if found then return true; end if;
  perform public.queue_meeting_emails(m, 'confirmed');
  return true;
end;
$$;

-- Work for the scheduled job.
--   sync    the calendar doesn't match the meeting yet
--   forget  calendar entries to delete, from two weeks before purge_old_data deletes the meeting
create function public.meeting_jobs() returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'sync', (select coalesce(jsonb_agg(id), '[]') from (select id from public.meetings
      where calendar_status in ('waiting', 'failed') and (ends_at > now() or status in ('cancelled', 'rejected'))
        and updated_at < now() - interval '2 minutes' -- a visitor's own request may still be working on it
      order by calendar_tried_at nulls first, starts_at limit 10) a),
    'forget', (select coalesce(jsonb_agg(id), '[]') from (select id from public.meetings
      where calendar_status <> 'none' and ends_at < now() - interval '12 months' + interval '14 days'
      order by calendar_tried_at nulls first limit 10) b));
$$;

-- Called at the end, so that "last run" means a run that finished
create function public.meeting_jobs_done() returns void
language sql security invoker set search_path = ''
as $$
  update public.meeting_settings set last_job_run = now() where id;
$$;

-- Deletes what the privacy page says is deleted (runs daily, see migration 2)
create or replace function public.purge_old_data() returns void
language sql security invoker set search_path = ''
as $$
  delete from public.rate_limits where window_start < now() - interval '2 days';
  delete from public.conversations where status <> 'enquiry' and last_message_at < now() - interval '90 days';
  delete from public.analytics_events where created_at < now() - interval '13 months';
  -- Any status, counted from the meeting date. Notes and the email history go with it.
  delete from public.meetings where ends_at < now() - interval '12 months';
$$;

-- Two more things the statistics count
alter table public.analytics_events drop constraint analytics_events_event_check;
alter table public.analytics_events add constraint analytics_events_event_check check (event in (
  'page_view', 'service_viewed', 'project_opened', 'pricing_viewed', 'contact_opened', 'platforms_viewed',
  'enquiry_started', 'enquiry_submitted', 'chat_opened', 'chat_started', 'chat_completed', 'booking_opened', 'meeting_booked'));

-- Functions are open to everyone by default: close them, then open them for the server
revoke execute on function public.check_time_zone(), public.open_slots(text, uuid), public.meeting_options(),
  public.queue_meeting_emails(public.meetings, text, text, boolean), public.book_meeting(jsonb, boolean), public.get_meeting(uuid),
  public.change_meeting(uuid, text, text, timestamptz, integer, text, text, boolean, boolean, uuid), public.save_meeting_calendar(uuid, integer, text, text), public.set_meeting_link(uuid, text), public.repeated_booking(uuid, text), public.meeting_emailed(uuid),
  public.claim_meeting_emails(uuid), public.finish_meeting_email(bigint, text), public.resend_meeting_details(uuid), public.meeting_jobs(), public.meeting_jobs_done() from public, anon, authenticated;
grant execute on function public.open_slots(text, uuid), public.meeting_options(),
  public.queue_meeting_emails(public.meetings, text, text, boolean), public.book_meeting(jsonb, boolean), public.get_meeting(uuid),
  public.change_meeting(uuid, text, text, timestamptz, integer, text, text, boolean, boolean, uuid), public.save_meeting_calendar(uuid, integer, text, text), public.set_meeting_link(uuid, text), public.repeated_booking(uuid, text), public.meeting_emailed(uuid),
  public.claim_meeting_emails(uuid), public.finish_meeting_email(bigint, text), public.resend_meeting_details(uuid), public.meeting_jobs(), public.meeting_jobs_done() to service_role;
grant select, insert, update, delete on public.meeting_settings, public.meeting_types, public.meeting_hours, public.meeting_blocks,
  public.meetings, public.meeting_notes, public.meeting_emails to service_role;

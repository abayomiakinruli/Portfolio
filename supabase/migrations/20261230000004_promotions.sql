-- =========================================================
-- LazyBox: promotions (discounts on everything except the optional add-ons)
--
-- Who can do what
--   Visitors             nothing directly. The "promotion" Edge Function tells the website
--                        which offer is running now, and nothing else.
--   Administrators       read promotions and their history. They change them only through
--                        the three functions below, which check every value and write the
--                        history in the same step. Nobody can edit or delete the history.
--
-- The database clock decides when an offer starts and ends, so nothing has to run at that
-- moment. Two offers can't run at the same time, so a discount can't be applied twice.
-- =========================================================
create table public.promotions (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 60),
  message text not null check (char_length(message) between 10 and 240),
  percent integer not null check (percent between 1 and 90),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,                         -- empty: runs until it is closed
  closed_at timestamptz,                       -- closed by an administrator
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  constraint promotions_no_overlap exclude using gist
    (tstzrange(starts_at, greatest(starts_at, coalesce(least(ends_at, closed_at), 'infinity'))) with &&)
);

create table public.promotion_history (
  id bigint generated always as identity primary key,
  promotion_id uuid not null references public.promotions (id),
  action text not null check (action in ('created', 'edited', 'extended', 'closed')),
  changes jsonb not null default '{}'::jsonb,  -- {"percent": [10, 15]}: before and after
  admin_id uuid references auth.users (id) on delete set null,
  admin_email text,                            -- empty: set up together with the database
  created_at timestamptz not null default now()
);
create index promotion_history_created_idx on public.promotion_history (id desc);

alter table public.promotions enable row level security;
alter table public.promotion_history enable row level security;
revoke all on public.promotions, public.promotion_history from anon, authenticated, service_role;
grant select on public.promotions, public.promotion_history to authenticated;
create policy "Administrators read promotions" on public.promotions for select to authenticated using ((select public.is_admin()));
create policy "Administrators read promotion history" on public.promotion_history for select to authenticated using ((select public.is_admin()));

-- The offer that is running now, or null, and how long until that can change by itself
create function public.current_promotion() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'promotion', (select jsonb_build_object('title', title, 'message', message, 'percent', percent, 'starts_at', starts_at, 'ends_at', ends_at)
      from public.promotions where closed_at is null and starts_at <= now() and (ends_at is null or ends_at > now())),
    'next_change_ms', (select ceil(extract(epoch from min(x.at) - now()) * 1000)::bigint from (
      select starts_at as at from public.promotions where closed_at is null
      union all select ends_at from public.promotions where closed_at is null) x where x.at > now()));
$$;

-- Writes one line of history. Only the functions below can call it.
create function public.log_promotion(p_old public.promotions, p_new public.promotions, p_action text) returns void
language sql security definer set search_path = ''
as $$
  insert into public.promotion_history (promotion_id, action, changes, admin_id, admin_email)
  select (p_new).id, p_action,
    (select coalesce(jsonb_object_agg(n.key, jsonb_build_array(o.value, n.value)), '{}') from jsonb_each(to_jsonb(p_new)) n
      left join jsonb_each(to_jsonb(p_old)) o using (key)
      where n.key in ('title', 'message', 'percent', 'starts_at', 'ends_at', 'closed_at') and n.value is distinct from coalesce(o.value, 'null'::jsonb)),
    (select auth.uid()), (select auth.jwt()) ->> 'email';
$$;

-- Creates a promotion (p_id is null) or edits one that has not ended. Every value is checked
-- here again, whatever the dashboard sent. The start can't be changed once it has started.
create function public.save_promotion(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_old public.promotions;
  v_new public.promotions;
begin
  if not public.is_admin() then raise exception 'Not an administrator' using errcode = '42501'; end if;
  if p_id is not null then
    select * into v_old from public.promotions where id = p_id for update;
    if not found then return jsonb_build_object('error', 'promotion_not_found'); end if;
    if v_old.closed_at is not null or v_old.ends_at <= now() then return jsonb_build_object('error', 'promotion_ended'); end if;
  end if;
  v_new := v_old;
  v_new.title := btrim(regexp_replace(coalesce(p ->> 'title', ''), '\s+', ' ', 'g'));
  v_new.message := btrim(regexp_replace(coalesce(p ->> 'message', ''), '\s+', ' ', 'g'));
  if char_length(v_new.title) not between 3 and 60 then return jsonb_build_object('error', 'invalid_title'); end if;
  if char_length(v_new.message) not between 10 and 240 then return jsonb_build_object('error', 'invalid_message'); end if;
  if coalesce(p ->> 'percent', '') !~ '^[0-9]{1,2}$' or (p ->> 'percent')::integer not between 1 and 90 then return jsonb_build_object('error', 'invalid_percent'); end if;
  v_new.percent := (p ->> 'percent')::integer;
  begin
    if p_id is null or v_old.starts_at > now() then
      v_new.starts_at := greatest(coalesce(nullif(p ->> 'starts_at', '')::timestamptz, now()), now()); -- empty or past: now
    end if;
    v_new.ends_at := nullif(p ->> 'ends_at', '')::timestamptz;
  exception when others then return jsonb_build_object('error', 'invalid_dates');
  end;
  if v_new.ends_at <= greatest(v_new.starts_at, now()) or not isfinite(v_new.starts_at) or not isfinite(coalesce(v_new.ends_at, now())) then return jsonb_build_object('error', 'invalid_dates'); end if;

  if p_id is null then
    insert into public.promotions (title, message, percent, starts_at, ends_at)
    values (v_new.title, v_new.message, v_new.percent, v_new.starts_at, v_new.ends_at) returning * into v_new;
  else
    update public.promotions set title = v_new.title, message = v_new.message, percent = v_new.percent, starts_at = v_new.starts_at, ends_at = v_new.ends_at
    where id = p_id returning * into v_new;
  end if;
  if v_new is distinct from v_old then
    perform public.log_promotion(v_old, v_new, case when p_id is null then 'created' else 'edited' end);
  end if;
  return jsonb_build_object('id', v_new.id);
exception when exclusion_violation then
  return jsonb_build_object('error', 'promotion_overlap');
end;
$$;

-- Gives a promotion that has not ended a later end, or a first end when it had none
create function public.extend_promotion(p_id uuid, p_ends_at timestamptz) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_old public.promotions;
  v_new public.promotions;
begin
  if not public.is_admin() then raise exception 'Not an administrator' using errcode = '42501'; end if;
  select * into v_old from public.promotions where id = p_id for update;
  if not found then return jsonb_build_object('error', 'promotion_not_found'); end if;
  if v_old.closed_at is not null or v_old.ends_at <= now() then return jsonb_build_object('error', 'promotion_ended'); end if;
  if p_ends_at is null or not isfinite(p_ends_at) or p_ends_at <= greatest(now(), v_old.starts_at, v_old.ends_at) then return jsonb_build_object('error', 'not_later'); end if;
  update public.promotions set ends_at = p_ends_at where id = p_id returning * into v_new;
  perform public.log_promotion(v_old, v_new, 'extended');
  return jsonb_build_object('id', v_new.id);
exception when exclusion_violation then
  return jsonb_build_object('error', 'promotion_overlap');
end;
$$;

-- Ends a promotion now, or calls off one that has not started. It can't be reopened.
create function public.close_promotion(p_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_old public.promotions;
  v_new public.promotions;
begin
  if not public.is_admin() then raise exception 'Not an administrator' using errcode = '42501'; end if;
  select * into v_old from public.promotions where id = p_id for update;
  if not found then return jsonb_build_object('error', 'promotion_not_found'); end if;
  if v_old.closed_at is not null or v_old.ends_at <= now() then return jsonb_build_object('error', 'promotion_ended'); end if;
  update public.promotions set closed_at = now() where id = p_id returning * into v_new;
  perform public.log_promotion(v_old, v_new, 'closed');
  return jsonb_build_object('id', v_new.id);
end;
$$;

revoke execute on function public.current_promotion(), public.log_promotion(public.promotions, public.promotions, text),
  public.save_promotion(uuid, jsonb), public.extend_promotion(uuid, timestamptz), public.close_promotion(uuid) from public, anon, authenticated, service_role;
grant execute on function public.current_promotion() to service_role;
grant execute on function public.save_promotion(uuid, jsonb), public.extend_promotion(uuid, timestamptz), public.close_promotion(uuid) to authenticated;

-- The launch offer. It runs from the moment this migration is applied until an administrator
-- closes it or gives it an end date under Promotions in the dashboard.
with offer as (
  insert into public.promotions (title, message, percent)
  values ('LAZYBOX LAUNCH OFFER', 'Enjoy 10% OFF websites, online stores, custom builds, setup and redesign.', 10)
  returning *
)
insert into public.promotion_history (promotion_id, action, changes)
select id, 'created', jsonb_build_object('title', jsonb_build_array(null, title), 'message', jsonb_build_array(null, message), 'percent', jsonb_build_array(null, percent), 'starts_at', jsonb_build_array(null, starts_at)) from offer;

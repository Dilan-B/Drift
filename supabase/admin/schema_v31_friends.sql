-- ────────────────────────────────────────────────────────────
-- Drift schema v31 — Friends: posted timelapses and pacts
--
-- 1. FRIENDSHIPS, made safe to hang private video on. Two holes in what was
--    live on 2026-12-25:
--      a. the insert policy never looked at `status`, so anyone could write an
--         already-accepted friendship with a stranger and become their "friend";
--      b. only the receiver could update a row, so when the person who SENT the
--         request tapped "Remove friend", nothing happened and no error came back.
--    A trigger now owns the transitions. Version 1.3.1 keeps working: it only
--    ever inserts 'pending', accepts as the receiver, and removes.
--
-- 2. POSTS. One row per posted timelapse. The files sit in the private bucket
--    `posts` as <uid>/<post id>.mp4 and .jpg, and can be read by exactly the
--    people who can read the row. Clients can't write posts at all: the `posts`
--    edge function screens the words and pictures, then inserts.
--
-- 3. REPORTS AND BLOCKS (App Store 1.2). A report hides the post from whoever
--    reported it at once, and from everyone at two reports. health-check emails
--    us while any report is unhandled; close it with moderate_report().
--
-- 4. PACTS. Two friends keep their apps locked until both have proven a task.
--    Whether a side is done is read off tasks.verified_at, which only
--    verify-task can write, so nobody can say they finished. Every pact has an
--    end (1 hour for an invitation, 4 once joined) and either side can leave,
--    so a friend who disappears can't keep your phone locked.
--
-- Children never post, see posts or make pacts: all of it needs a personal
-- account, and so does being counted as a friend here.
--
-- Idempotent.
-- ────────────────────────────────────────────────────────────


-- ── 1. Blocks ────────────────────────────────────────────────
create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists blocks_blocked on public.blocks (blocked_id) where removed_at is null;
alter table public.blocks enable row level security;
drop policy if exists "blocks: read own" on public.blocks;
create policy "blocks: read own" on public.blocks for select using (blocker_id = auth.uid());
-- No write policies: block_user() / unblock_user() below.

-- Internal: not callable by clients, or anyone could ask who blocked whom.
create or replace function public.block_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.blocks
    where removed_at is null and ((blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a)));
$$;
revoke all on function public.block_between(uuid, uuid) from public, anon, authenticated;


-- ── 2. Friendships ───────────────────────────────────────────
create or replace function public.friendships_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return new; end if;   -- service role, cron

  if tg_op = 'INSERT' then
    if new.status is distinct from 'pending' then raise exception 'friendship_must_start_pending' using errcode = '42501'; end if;
    if new.user_id = new.friend_id then raise exception 'friendship_with_self' using errcode = '42501'; end if;
    if public.block_between(new.user_id, new.friend_id) then raise exception 'friend_request_failed' using errcode = '42501'; end if;
    return new;
  end if;

  if new.user_id <> old.user_id or new.friend_id <> old.friend_id then
    raise exception 'friendship_people_are_fixed' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    if new.status = 'accepted' and (me <> old.friend_id or old.status <> 'pending') then
      raise exception 'only_the_receiver_accepts' using errcode = '42501';
    elsif new.status = 'declined' and me <> old.friend_id then
      raise exception 'only_the_receiver_declines' using errcode = '42501';
    elsif new.status = 'pending' then   -- asking again after a removal
      if me <> old.user_id then raise exception 'only_the_sender_asks_again' using errcode = '42501'; end if;
      new.removed_at := null;
    end if;
    if new.status in ('pending', 'accepted') and public.block_between(new.user_id, new.friend_id) then
      raise exception 'friend_request_failed' using errcode = '42501';
    end if;
    new.status_changed_at := now();
  end if;
  return new;
end; $$;

drop trigger if exists friendships_guard_trg on public.friendships;
create trigger friendships_guard_trg before insert or update on public.friendships
  for each row execute function public.friendships_guard();

drop policy if exists "friendships: insert own request" on public.friendships;
create policy "friendships: insert own request" on public.friendships
  for insert with check (auth.uid() = user_id and status = 'pending');
drop policy if exists "friendships: only receiver may accept" on public.friendships;
drop policy if exists "friendships: participants update" on public.friendships;
create policy "friendships: participants update" on public.friendships
  for update using (auth.uid() = user_id or auth.uid() = friend_id)
  with check (auth.uid() = user_id or auth.uid() = friend_id);

-- About the caller only, so it can't be used to look up other people's friends.
create or replace function public.is_my_friend(p_other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
    and exists (select 1 from public.friendships f where f.status = 'accepted'
      and ((f.user_id = auth.uid() and f.friend_id = p_other) or (f.friend_id = auth.uid() and f.user_id = p_other)))
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.account_type = 'personal')
    and not public.block_between(auth.uid(), p_other);
$$;
revoke all on function public.is_my_friend(uuid) from public, anon;
grant execute on function public.is_my_friend(uuid) to authenticated;

create or replace function public.block_user(p_other uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or p_other is null or p_other = auth.uid() then raise exception 'bad_request'; end if;
  insert into public.blocks (blocker_id, blocked_id) values (auth.uid(), p_other)
    on conflict (blocker_id, blocked_id) do update set removed_at = null, created_at = now();
  update public.friendships set status = 'removed', removed_at = now()
   where status <> 'removed'
     and ((user_id = auth.uid() and friend_id = p_other) or (user_id = p_other and friend_id = auth.uid()));
end; $$;
create or replace function public.unblock_user(p_other uuid) returns void
language sql security definer set search_path = public as $$
  update public.blocks set removed_at = now() where blocker_id = auth.uid() and blocked_id = p_other and removed_at is null;
$$;
revoke all on function public.block_user(uuid), public.unblock_user(uuid) from public, anon;
grant execute on function public.block_user(uuid), public.unblock_user(uuid) to authenticated;


-- ── 3. Posts and reports ─────────────────────────────────────
create table if not exists public.posts (
  id         uuid primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 200),
  note       text check (char_length(note) <= 200),
  minutes    integer not null check (minutes between 1 and 1440),
  has_clip   boolean not null default true,   -- false: only the still
  created_at timestamptz not null default now(),
  hidden_at  timestamptz,                     -- reported: only its owner sees it
  deleted_at timestamptz
);
create index if not exists posts_user_time on public.posts (user_id, created_at desc) where deleted_at is null;
create index if not exists posts_time on public.posts (created_at desc) where deleted_at is null;
alter table public.posts enable row level security;

create table if not exists public.post_reports (
  id          uuid primary key default gen_random_uuid(),
  post_id     uuid not null references public.posts(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  handled_at  timestamptz,
  unique (post_id, reporter_id)
);
create index if not exists post_reports_open on public.post_reports (created_at) where handled_at is null;
alter table public.post_reports enable row level security;

drop policy if exists "reports: read own" on public.post_reports;
create policy "reports: read own" on public.post_reports for select using (reporter_id = auth.uid());

drop policy if exists "posts: own or a friend's" on public.posts;
create policy "posts: own or a friend's" on public.posts for select using (
  deleted_at is null and (
    user_id = auth.uid()
    or (hidden_at is null and public.is_my_friend(user_id)
        and not exists (select 1 from public.post_reports r where r.post_id = posts.id and r.reporter_id = auth.uid()))
  )
);
-- No write policies on posts: the `posts` edge function writes them.

-- The inner select runs under the posts policy, so you can only report what you can see.
drop policy if exists "reports: report a visible post" on public.post_reports;
create policy "reports: report a visible post" on public.post_reports for insert with check (
  reporter_id = auth.uid() and handled_at is null
  and exists (select 1 from public.posts p where p.id = post_id and p.user_id <> auth.uid())
);

create or replace function public.post_reported() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.post_reports where post_id = new.post_id) >= 2 then
    update public.posts set hidden_at = coalesce(hidden_at, now()) where id = new.post_id;
  end if;
  return new;
end; $$;
drop trigger if exists post_reported_trg on public.post_reports;
create trigger post_reported_trg after insert on public.post_reports
  for each row execute function public.post_reported();

-- For us, in the SQL editor. true takes the post down for good; false puts it back.
--   select id, post_id, created_at from post_reports where handled_at is null;
create or replace function public.moderate_report(p_report uuid, p_take_down boolean) returns void
language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  select post_id into pid from public.post_reports where id = p_report;
  if pid is null then raise exception 'no such report'; end if;
  update public.posts set
    deleted_at = case when p_take_down then coalesce(deleted_at, now()) else deleted_at end,
    hidden_at  = case when p_take_down then coalesce(hidden_at, now()) else null end
   where id = pid;
  update public.post_reports set handled_at = now() where post_id = pid and handled_at is null;
end; $$;
revoke all on function public.moderate_report(uuid, boolean) from public, anon, authenticated;
grant execute on function public.moderate_report(uuid, boolean) to service_role;

do $$ declare t text; begin
  foreach t in array array['posts', 'post_reports', 'blocks'] loop
    execute format('drop trigger if exists no_hard_delete on public.%I', t);
    execute format('create trigger no_hard_delete before delete on public.%I for each row execute function public.prevent_hard_delete()', t);
  end loop;
end $$;


-- ── 4. Files ─────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('posts', 'posts', false, 12582912, array['video/mp4', 'image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Your own folder, a fresh post id, and at most 40 files a day. Once a post
-- exists its files are frozen: swapping one would dodge the screening.
create or replace function public.can_upload_post_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public, storage as $$
declare me text := auth.uid()::text;
begin
  if me is null or p_name !~ ('^' || me || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(mp4|jpg)$') then return false; end if;
  if not public.current_user_email_confirmed() then return false; end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and account_type = 'personal') then return false; end if;
  if exists (select 1 from public.posts where id = substr(p_name, 38, 36)::uuid) then return false; end if;
  return (select count(*) from storage.objects
           where bucket_id = 'posts' and name like me || '/%' and created_at > now() - interval '1 day') < 40;
end; $$;
revoke all on function public.can_upload_post_file(text) from public, anon;
grant execute on function public.can_upload_post_file(text) to authenticated;

drop policy if exists "posts files: upload own" on storage.objects;
create policy "posts files: upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'posts' and public.can_upload_post_file(name));
-- Again the posts policy decides, so a removed friend loses the files too.
drop policy if exists "posts files: read with the post" on storage.objects;
create policy "posts files: read with the post" on storage.objects for select to authenticated
  using (bucket_id = 'posts' and exists (
    select 1 from public.posts p
     where p.user_id::text = split_part(objects.name, '/', 1)
       and p.id::text = split_part(split_part(objects.name, '/', 2), '.', 1)));


-- ── 5. Pacts ─────────────────────────────────────────────────
create table if not exists public.pacts (
  id               uuid primary key default gen_random_uuid(),
  starter_id       uuid not null references public.profiles(id) on delete cascade,
  friend_id        uuid not null references public.profiles(id) on delete cascade,
  created_at       timestamptz not null default now(),
  ends_at          timestamptz not null default now() + interval '1 hour',
  joined_at        timestamptz,
  starter_done_at  timestamptz,
  friend_done_at   timestamptz,
  starter_told_at  timestamptz,   -- the other side has been told this one finished
  friend_told_at   timestamptz,
  closed_at        timestamptz,
  outcome          text check (outcome in ('done', 'left', 'declined')),   -- null once ends_at passes: ran out
  check (starter_id <> friend_id)
);
create index if not exists pacts_starter on public.pacts (starter_id, created_at desc);
create index if not exists pacts_friend on public.pacts (friend_id, created_at desc);
alter table public.pacts enable row level security;
drop policy if exists "pacts: read own" on public.pacts;
create policy "pacts: read own" on public.pacts for select using (auth.uid() in (starter_id, friend_id));
-- No write policies: the functions below, which the `pacts` edge function calls.

-- One live pact per person. Both people are locked in a fixed order, so two
-- friends inviting each other at once can't both get through.
create or replace function public.start_pact(p_friend uuid) returns public.pacts
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); made public.pacts;
begin
  if me is null or p_friend is null or p_friend = me or not public.is_my_friend(p_friend)
     or not exists (select 1 from public.profiles where id = p_friend and account_type = 'personal') then
    raise exception 'not_friends' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('pact' || least(me, p_friend)::text));
  perform pg_advisory_xact_lock(hashtext('pact' || greatest(me, p_friend)::text));
  if exists (select 1 from public.pacts where closed_at is null and ends_at > now()
              and (starter_id in (me, p_friend) or friend_id in (me, p_friend))) then
    raise exception 'busy';
  end if;
  if (select count(*) from public.pacts where starter_id = me and created_at > now() - interval '1 day') >= 10 then
    raise exception 'limit';   -- each one sends a push
  end if;
  insert into public.pacts (starter_id, friend_id) values (me, p_friend) returning * into made;
  return made;
end; $$;

create or replace function public.answer_pact(p_id uuid, p_yes boolean) returns public.pacts
language plpgsql security definer set search_path = public as $$
declare it public.pacts;
begin
  update public.pacts set
    joined_at = case when p_yes then now() end,
    ends_at   = case when p_yes then now() + interval '4 hours' else ends_at end,
    closed_at = case when p_yes then null else now() end,
    outcome   = case when p_yes then null else 'declined' end
   where id = p_id and friend_id = auth.uid() and joined_at is null and closed_at is null and ends_at > now()
   returning * into it;
  if it.id is null then raise exception 'gone'; end if;
  return it;
end; $$;

create or replace function public.leave_pact(p_id uuid) returns public.pacts
language plpgsql security definer set search_path = public as $$
declare it public.pacts;
begin
  update public.pacts set closed_at = now(), outcome = 'left'
   where id = p_id and auth.uid() in (starter_id, friend_id) and closed_at is null and ends_at > now()
   returning * into it;
  if it.id is null then raise exception 'gone'; end if;
  return it;
end; $$;
revoke all on function public.start_pact(uuid), public.answer_pact(uuid, boolean), public.leave_pact(uuid) from public, anon;
grant execute on function public.start_pact(uuid), public.answer_pact(uuid, boolean), public.leave_pact(uuid) to authenticated;

-- A task was just proven. Never lets a pact get in the way of the proof itself.
create or replace function public.pact_task_proven() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.pacts set
    starter_done_at = case when starter_id = new.user_id then coalesce(starter_done_at, now()) else starter_done_at end,
    friend_done_at  = case when friend_id = new.user_id then coalesce(friend_done_at, now()) else friend_done_at end
   where closed_at is null and ends_at > now()
     and (starter_id = new.user_id or (friend_id = new.user_id and joined_at is not null));
  update public.pacts set closed_at = now(), outcome = 'done'
   where closed_at is null and starter_done_at is not null and friend_done_at is not null
     and new.user_id in (starter_id, friend_id);
  return new;
exception when others then
  raise warning 'pact_task_proven: %', sqlerrm;
  return new;
end; $$;
drop trigger if exists pact_task_proven_trg on public.tasks;
create trigger pact_task_proven_trg after update of verified_at on public.tasks
  for each row when (old.verified_at is null and new.verified_at is not null)
  execute function public.pact_task_proven();

-- Not friends anymore (removed or blocked): the pact goes too.
create or replace function public.pact_friendship_over() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.pacts set closed_at = now(), outcome = 'left'
   where closed_at is null
     and ((starter_id = new.user_id and friend_id = new.friend_id) or (starter_id = new.friend_id and friend_id = new.user_id));
  return new;
end; $$;
drop trigger if exists pact_friendship_over_trg on public.friendships;
create trigger pact_friendship_over_trg after update of status on public.friendships
  for each row when (old.status = 'accepted' and new.status <> 'accepted')
  execute function public.pact_friendship_over();

drop trigger if exists no_hard_delete on public.pacts;
create trigger no_hard_delete before delete on public.pacts for each row execute function public.prevent_hard_delete();

-- Live updates. The app has always listened for friendships, but the table was
-- never published, so new requests only showed up on a refresh.
do $$ declare t text; begin
  foreach t in array array['pacts', 'friendships'] loop
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;


-- ── 6. Erasure ───────────────────────────────────────────────
-- schema_v23's erase_account(), plus posts, reports, blocks and pacts. delete-account
-- and family-privacy remove the files.
create or replace function public.erase_account(p_uid uuid)
returns setof uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  kid uuid;
  fam uuid;
  anon text := 'deleted_' || substr(replace(p_uid::text, '-', ''), 1, 18);
begin
  if p_uid is null then return; end if;
  perform set_config('drift.erasure', 'on', true);

  -- Parent: erase every child first, then the families themselves.
  for fam in select id from public.families where parent_id = p_uid loop
    for kid in
      select user_id from public.family_members
       where family_id = fam and role = 'child'
    loop
      return query select * from public.erase_account(kid);
    end loop;
    delete from public.family_pins where family_id = fam;
    update public.families
       set active = false, deleted_at = coalesce(deleted_at, now()),
           consent_at = null, consent_version = null, consent_method = null
     where id = fam;
  end loop;

  delete from public.family_members        where user_id = p_uid;
  delete from public.app_requests          where child_id = p_uid;
  delete from public.tasks                 where user_id = p_uid;
  delete from public.credit_ledger         where user_id = p_uid;
  delete from public.blocked_apps          where user_id = p_uid;
  delete from public.screen_time           where user_id = p_uid;
  delete from public.ai_check_usage        where user_id = p_uid;
  delete from public.friendships           where user_id = p_uid or friend_id = p_uid;
  -- schema_v31. Reports on this user's posts go with the posts (cascade).
  delete from public.post_reports          where reporter_id = p_uid;
  delete from public.posts                 where user_id = p_uid;
  delete from public.blocks                where blocker_id = p_uid or blocked_id = p_uid;
  delete from public.pacts                 where starter_id = p_uid or friend_id = p_uid;
  delete from public.challenges            where challenger_id = p_uid or challenged_id = p_uid;
  delete from public.analytics_events      where user_id = p_uid;
  delete from public.push_tokens           where user_id = p_uid;
  delete from public.email_hashes          where user_id = p_uid;
  delete from public.onboarding_responses  where user_id = p_uid;
  delete from public.referral_events       where referrer_id = p_uid or referred_id = p_uid;
  delete from public.pro_overrides         where user_id = p_uid;
  delete from public.redeem_code_uses      where user_id = p_uid;
  delete from public.redeem_code_attempts  where user_id = p_uid;
  delete from public.beta_redeem_attempts  where user_id = p_uid;
  delete from public.trial_ip_log          where user_id = p_uid;
  update public.webhook_events set user_id = null where user_id = p_uid;
  -- feedback only exists on some environments.
  if to_regclass('public.feedback') is not null then
    execute 'delete from public.feedback where user_id = $1' using p_uid;
  end if;

  update public.profiles set
    username    = anon,
    full_name   = null,
    avatar_url  = null,
    avatar_seed = 'deleted',
    -- Subscription columns are left alone: profiles_guard_entitlement_columns
    -- rejects anyone but the webhook (purge_expired_data runs as postgres), and
    -- the account can't sign in again anyway. The Apple subscription itself
    -- is the user's to cancel — the delete dialog tells them so.
    stripe_customer_id = null,
    balance_seconds = 0,
    total_xp    = 0,
    updated_at  = now()
  where id = p_uid;

  return next p_uid;
end; $$;

revoke all on function public.erase_account(uuid) from public, anon, authenticated;
grant execute on function public.erase_account(uuid) to service_role;


-- ── Verification ─────────────────────────────────────────────
select
  to_regclass('public.posts') is not null as posts_table,
  to_regclass('public.post_reports') is not null as reports_table,
  to_regclass('public.blocks') is not null as blocks_table,
  to_regclass('public.pacts') is not null as pacts_table,
  exists (select 1 from pg_trigger where tgname = 'pact_task_proven_trg') as pact_trigger,
  exists (select 1 from pg_trigger where tgname = 'friendships_guard_trg') as friend_guard,
  (select not public from storage.buckets where id = 'posts') as bucket_private,
  pg_get_functiondef('public.erase_account(uuid)'::regprocedure) like '%public.posts%' as erase_covers_posts;

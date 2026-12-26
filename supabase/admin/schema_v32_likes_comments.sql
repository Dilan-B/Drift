-- ────────────────────────────────────────────────────────────
-- Drift schema v32 — Likes and comments on posts, and lifetime work stats
--
-- 1. LIKES. One row per person per post; unliking sets removed_at. You can like
--    what you can see, because the policies read `posts` under its own policy.
--
-- 2. COMMENTS. Anyone who can see a post can read and add to it. Clients can't
--    write them: the `posts` edge function screens the words first. The author
--    and the owner of the post can each take one down. A comment from someone
--    you blocked, or who blocked you, isn't shown to you.
--
-- 3. COMMENT REPORTS (App Store 1.2). As with posts: hidden from the reporter at
--    once and from everyone at two. health-check emails us; close one with
--    moderate_comment().
--
-- 4. WORK STATS. tasks.minutes is what was PLANNED, and "I'm done" unlocks at
--    half of that, so the time really worked gets its own column. Tasks from
--    before this count as planned. Deleting a finished task keeps its hours.
--
-- Idempotent.
-- ────────────────────────────────────────────────────────────


-- ── 1. Likes ─────────────────────────────────────────────────
create table if not exists public.post_likes (
  post_id    uuid not null references public.posts(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  primary key (post_id, user_id)
);
create index if not exists post_likes_user on public.post_likes (user_id);
alter table public.post_likes enable row level security;

-- Your own removed like stays visible to you, or liking again couldn't find it.
drop policy if exists "likes: on a visible post" on public.post_likes;
create policy "likes: on a visible post" on public.post_likes for select using (
  (removed_at is null or user_id = auth.uid()) and exists (select 1 from public.posts p where p.id = post_id)
);
drop policy if exists "likes: like a visible post" on public.post_likes;
create policy "likes: like a visible post" on public.post_likes for insert with check (
  user_id = auth.uid() and exists (select 1 from public.posts p where p.id = post_id)
);
drop policy if exists "likes: change own" on public.post_likes;
create policy "likes: change own" on public.post_likes for update using (user_id = auth.uid()) with check (
  user_id = auth.uid() and exists (select 1 from public.posts p where p.id = post_id)
);


-- ── 2. Comments and reports ──────────────────────────────────
create table if not exists public.post_comments (
  id         uuid primary key,
  post_id    uuid not null references public.posts(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 300),
  created_at timestamptz not null default now(),
  hidden_at  timestamptz,
  deleted_at timestamptz
);
create index if not exists post_comments_post on public.post_comments (post_id, created_at) where deleted_at is null;
create index if not exists post_comments_user on public.post_comments (user_id, created_at desc);
alter table public.post_comments enable row level security;

create table if not exists public.comment_reports (
  id          uuid primary key default gen_random_uuid(),
  comment_id  uuid not null references public.post_comments(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  handled_at  timestamptz,
  unique (comment_id, reporter_id)
);
create index if not exists comment_reports_open on public.comment_reports (created_at) where handled_at is null;
create index if not exists comment_reports_reporter on public.comment_reports (reporter_id);
alter table public.comment_reports enable row level security;

-- One yes or no, so it never says which: reported, hidden or blocked.
create or replace function public.comment_shown(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.post_comments c where c.id = p_id and c.deleted_at is null and (
    c.user_id = auth.uid()
    or (c.hidden_at is null and not public.block_between(auth.uid(), c.user_id)
        and not exists (select 1 from public.comment_reports r where r.comment_id = c.id and r.reporter_id = auth.uid()))));
$$;
revoke all on function public.comment_shown(uuid) from public, anon;
grant execute on function public.comment_shown(uuid) to authenticated;

drop policy if exists "comments: on a visible post" on public.post_comments;
create policy "comments: on a visible post" on public.post_comments for select to authenticated using (
  deleted_at is null and exists (select 1 from public.posts p where p.id = post_id) and public.comment_shown(id)
);
-- No write policies: the `posts` edge function writes comments.

drop policy if exists "comment reports: read own" on public.comment_reports;
create policy "comment reports: read own" on public.comment_reports for select using (reporter_id = auth.uid());
drop policy if exists "comment reports: report a visible comment" on public.comment_reports;
create policy "comment reports: report a visible comment" on public.comment_reports for insert to authenticated with check (
  reporter_id = auth.uid() and handled_at is null
  and exists (select 1 from public.post_comments c where c.id = comment_id and c.user_id <> auth.uid())
);

create or replace function public.comment_reported() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.comment_reports where comment_id = new.comment_id) >= 2 then
    update public.post_comments set hidden_at = coalesce(hidden_at, now()) where id = new.comment_id;
  end if;
  return new;
end; $$;
drop trigger if exists comment_reported_trg on public.comment_reports;
create trigger comment_reported_trg after insert on public.comment_reports
  for each row execute function public.comment_reported();

-- For us, in the SQL editor. true takes it down for good; false puts it back.
create or replace function public.moderate_comment(p_report uuid, p_take_down boolean) returns void
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  select comment_id into cid from public.comment_reports where id = p_report;
  if cid is null then raise exception 'no such report'; end if;
  update public.post_comments set
    deleted_at = case when p_take_down then coalesce(deleted_at, now()) else deleted_at end,
    hidden_at  = case when p_take_down then coalesce(hidden_at, now()) else null end
   where id = cid;
  update public.comment_reports set handled_at = now() where comment_id = cid and handled_at is null;
end; $$;
revoke all on function public.moderate_comment(uuid, boolean) from public, anon, authenticated;
grant execute on function public.moderate_comment(uuid, boolean) to service_role;

do $$ declare t text; begin
  foreach t in array array['post_likes', 'post_comments', 'comment_reports'] loop
    execute format('drop trigger if exists no_hard_delete on public.%I', t);
    execute format('create trigger no_hard_delete before delete on public.%I for each row execute function public.prevent_hard_delete()', t);
  end loop;
end $$;


-- ── 3. Work stats ────────────────────────────────────────────
alter table public.tasks add column if not exists worked_minutes integer check (worked_minutes between 0 and 1440);

-- Only on your own proven task, and never more than was planned.
create or replace function public.log_work(p_task uuid, p_minutes integer) returns void
language sql security definer set search_path = public as $$
  update public.tasks set worked_minutes = least(greatest(p_minutes, 0), minutes, 1440)
   where id = p_task and user_id = auth.uid() and verified_at is not null and worked_minutes is null;
$$;
create or replace function public.my_work_stats() returns table (longest_minutes integer, total_minutes bigint)
language sql stable security definer set search_path = public as $$
  select coalesce(max(coalesce(worked_minutes, minutes)), 0)::integer, coalesce(sum(coalesce(worked_minutes, minutes)), 0)::bigint
    from public.tasks where user_id = auth.uid() and done;
$$;
revoke all on function public.log_work(uuid, integer), public.my_work_stats() from public, anon;
grant execute on function public.log_work(uuid, integer), public.my_work_stats() to authenticated;


-- ── 4. Erasure ───────────────────────────────────────────────
-- schema_v31's erase_account(), plus likes, comments and their reports.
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
  -- schema_v32. What others wrote on this user's posts goes with the posts (cascade).
  delete from public.comment_reports       where reporter_id = p_uid;
  delete from public.post_comments         where user_id = p_uid;
  delete from public.post_likes            where user_id = p_uid;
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
  to_regclass('public.post_likes') is not null as likes_table,
  to_regclass('public.post_comments') is not null as comments_table,
  to_regclass('public.comment_reports') is not null as comment_reports_table,
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tasks' and column_name = 'worked_minutes') as worked_column,
  pg_get_functiondef('public.erase_account(uuid)'::regprocedure) like '%public.post_comments%' as erase_covers_comments;

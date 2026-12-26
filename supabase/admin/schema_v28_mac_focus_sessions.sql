-- ────────────────────────────────────────────────────────────
-- schema_v28_mac_focus_sessions.sql
--
-- Drift for Mac verifies a task by watching the work, not by a photo.
--
-- The Mac app runs Apple's on-device model (Foundation Models) over what the
-- user is doing during a task: the front app, window titles, visited hosts and
-- on-screen text. That evidence never leaves the Mac, so the server cannot
-- re-judge it the way verify-task re-judges a photo. What the server CAN hold
-- is the clock:
--
--   1. mac-focus `start` writes a row here with a server timestamp. The client
--      cannot write this table at all.
--   2. mac-focus `claim` caps the claimed on-task seconds at the wall time
--      since that start, requires most of the task's length, applies the free
--      allowance and the reward caps, then stamps tasks.verified_at.
--
-- So a modified client can lie about WHAT it did, but not about HOW LONG it
-- has been, and never past the same caps a photo-verified task pays out.
--
-- Erasure: task_id cascades from tasks, which erase_account() already deletes
-- (with drift.erasure on, so prevent_hard_delete lets the cascade through).
-- That is why erase_account() is not touched here.
--
-- Also widens tasks.proof_kind with 'activity' (the Mac path).
--
-- DEPENDS ON schema_v6_proof_gate.sql, schema_v23_privacy.sql. Safe to re-run.
-- ────────────────────────────────────────────────────────────

create table if not exists public.mac_focus_sessions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users on delete cascade,
  task_id         uuid not null references public.tasks(id) on delete cascade,
  started_at      timestamptz not null default now(),
  claimed_at      timestamptz,
  -- What the client reported, and what was paid on after capping at wall time.
  reported_on_task_seconds int,
  on_task_seconds int,
  created_at      timestamptz not null default now()
);

comment on table public.mac_focus_sessions is
  'Server-timed focus sessions from Drift for Mac. Written by the mac-focus edge function only (service role).';

create index if not exists mac_focus_sessions_user_started
  on public.mac_focus_sessions (user_id, started_at desc);

alter table public.mac_focus_sessions enable row level security;

drop policy if exists "mac_focus_sessions: own select" on public.mac_focus_sessions;
create policy "mac_focus_sessions: own select" on public.mac_focus_sessions
  for select using (auth.uid() = user_id);
-- No insert / update / delete policy: only the service role writes here.

drop trigger if exists no_hard_delete on public.mac_focus_sessions;
create trigger no_hard_delete before delete on public.mac_focus_sessions
  for each row execute function public.prevent_hard_delete();


-- tasks.proof_kind: add 'activity'.
alter table public.tasks drop constraint if exists tasks_proof_kind_check;
alter table public.tasks
  add constraint tasks_proof_kind_check
  check (proof_kind is null or proof_kind in ('text', 'photo', 'video', 'assisted', 'activity'))
  not valid;
alter table public.tasks validate constraint tasks_proof_kind_check;

comment on column public.tasks.proof_kind is
  'How the task was proven: text | photo | video | assisted | activity. "activity" is Drift for Mac: on-device judging of the work itself, server-timed via mac_focus_sessions.';


-- Verification (not in the migration):
-- select count(*) from public.mac_focus_sessions;
-- select pg_get_constraintdef(oid) from pg_constraint where conname = 'tasks_proof_kind_check';

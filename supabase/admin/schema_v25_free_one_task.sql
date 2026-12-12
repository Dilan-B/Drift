-- ────────────────────────────────────────────────────────────
-- Drift schema v25 — Free tier: 1 verified task a day (was 3)
--
-- schema_v21 seeded app_config.free_daily_tasks = '3'. Three approved AI checks
-- a day turned out to be most of what a typical user does, so free had little
-- reason to upgrade. It drops to 1. Pro is unchanged; Lockbox was already
-- Pro-only (free gets the Drift In timer).
--
-- Unlike v21 this is an UPDATE, not insert-on-conflict-do-nothing: the row
-- already exists in production with '3', and do-nothing would leave it there.
-- Re-running is harmless but WILL reset a hand-tuned value back to 1.
--
-- verify-task reads the row with a 60s cache, so it takes effect within a
-- minute of applying. Clients read it on launch for the "out of tasks" alert;
-- old builds that cached 3 still get turned away by the server after one.
--
-- DEPENDS ON schema_v21_free_tier.sql.
-- ────────────────────────────────────────────────────────────

insert into public.app_config (key, value)
values ('free_daily_tasks', '1')
on conflict (key) do update set value = excluded.value, updated_at = now();

-- Verify
do $$
begin
  if (select value from public.app_config where key = 'free_daily_tasks') <> '1'
    then raise exception 'free_daily_tasks is not 1'; end if;
end $$;

select key, value, updated_at from public.app_config
where key in ('free_daily_tasks', 'enforce_pro_gating');

-- schema_v29 — health_stats() stops counting task evaluations as AI errors.
--
-- evaluate-task writes one ai_check_usage row per evaluation, tagged
-- proof_kind = 'evaluate' and always with verified NULL (there is no verdict
-- to record). health_stats() read every "proof_kind set, verified NULL" row as
-- a verification that reached the model and failed, so three people adding
-- tasks on 2026-12-12 fired "Task verification is failing for users
-- (3 errors, 0 verdicts in 3h)" while verify-task had not been called at all.
--
-- Safe to re-run.

create or replace function public.health_stats(p_hours int)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'passed',    count(*) filter (where verified is true),
    'rejected',  count(*) filter (where verified is false),
    'ai_errors', count(*) filter (where verified is null and proof_kind is not null
                                    and proof_kind not in ('gated', 'evaluate')
                                    and proof_kind not like '%\_question'),
    'gated',     count(*) filter (where proof_kind = 'gated'),
    'last_verdict_at', (select max(created_at) from public.ai_check_usage
                         where verified is not null and proof_kind is distinct from 'evaluate')
  )
  from public.ai_check_usage
  where created_at > now() - make_interval(hours => p_hours);
$$;
revoke all on function public.health_stats(int) from public, anon, authenticated;
grant execute on function public.health_stats(int) to service_role;

-- Verify: ai_errors over the last day should no longer include evaluations.
select public.health_stats(24);

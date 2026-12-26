-- schema_v30: no welcome bonus.
--
-- New personal accounts used to start with 30 minutes (schema_v12/v13). In the
-- daily loop the first 30 minutes come from planning the day, so the bonus let
-- people skip the plan. This is handle_new_user() exactly as it ran in
-- production on 2026-12-24, minus the bonus; the family branch is unchanged.
--
-- Applied 2026-12-24, ahead of the relaunch release. Until people have that
-- version, new personal accounts start at zero and must finish a task first.
-- Safe to re-run.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  desired text;
  candidate text;
  tries int := 0;
  acct_type text := lower(coalesce(nullif(trim(new.raw_user_meta_data->>'account_type'), ''), 'personal'));
  fam_code text;
  code_tries int := 0;
begin
  if acct_type not in ('personal','parent','child') then
    acct_type := 'personal';
  end if;

  desired := coalesce(
    nullif(trim(new.raw_user_meta_data->>'username'), ''),
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    'drifter' || lower(substr(md5(random()::text || clock_timestamp()::text), 1, 8))
  );
  desired := lower(regexp_replace(desired, '[^a-zA-Z0-9_]', '', 'g'));
  if length(desired) < 3 then
    desired := 'drifter' || lower(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
  end if;
  desired := substr(desired, 1, 20);
  candidate := desired;

  -- Everyone starts at zero: personal accounts earn their first 30 minutes by
  -- planning the day, parents only manage, children earn through approval.
  loop
    begin
      insert into public.profiles (id, username, full_name, balance_seconds, account_type)
      values (new.id, candidate, coalesce(new.raw_user_meta_data->>'full_name', candidate), 0, acct_type)
      on conflict (id) do nothing;
      exit;
    exception
      when unique_violation then
        tries := tries + 1;
        if tries >= 20 then
          candidate := 'drifter' || lower(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
          begin
            insert into public.profiles (id, username, full_name, balance_seconds, account_type)
            values (new.id, candidate, coalesce(new.raw_user_meta_data->>'full_name', candidate), 0, acct_type)
            on conflict (id) do nothing;
          exception when others then null;
          end;
          exit;
        end if;
        candidate := substr(desired, 1, 18) || '_' || (tries + 1);
      when others then
        raise warning 'handle_new_user failed for %: %', new.id, sqlerrm;
        exit;
    end;
  end loop;

  -- Parent: create their family with a unique join code.
  if acct_type = 'parent' then
    begin
      loop
        fam_code := public.gen_family_code();
        begin
          insert into public.families (parent_id, code) values (new.id, fam_code);
          exit;
        exception when unique_violation then
          code_tries := code_tries + 1;
          if code_tries >= 10 then
            -- fall back to a longer code to guarantee termination
            fam_code := public.gen_family_code() || public.gen_family_code();
            insert into public.families (parent_id, code) values (new.id, fam_code)
            on conflict do nothing;
            exit;
          end if;
        end;
      end loop;
    exception when others then
      raise warning 'family creation failed for parent %: %', new.id, sqlerrm;
    end;
  end if;

  return new;
end; $function$;

-- Verify: expects one row, false.
select pg_get_functiondef('public.handle_new_user'::regproc) like '%welcome_bonus%' as still_grants_bonus;

-- Migration 7: the sheet's own vocabulary and its "column H" list.
--   1. task_status gains "Partial"; "In progress" is relabelled "Started" (John's word).
--   2. backlog_items: undated things to do (applications, proposals, reading) that get
--      scheduled onto a day when their time comes. Same RLS + owner guard as every table.
--   3. seed_user_extras(): idempotent additions on top of the original seed, run for
--      existing users now and by bootstrap_user() on every sign-in.

-- ---------------------------------------------------------------------------
-- backlog_items
-- ---------------------------------------------------------------------------
create table public.backlog_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null check (length(btrim(title)) > 0),
  asset_id uuid references public.assets on delete set null,
  priority text not null default 'medium' check (priority in ('high','medium','low')),
  status text not null default 'open' check (status in ('open','scheduled','done','dropped')),
  notes text,
  links text[] not null default '{}',
  -- Set when the item is scheduled onto a day: the task it became.
  task_id uuid references public.tasks on delete set null,
  scheduled_for date,
  source text not null default 'app',
  import_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint backlog_items_user_import_key_uq unique (user_id, import_key)
);
create index backlog_items_user_status_idx on public.backlog_items (user_id, status, created_at);

create trigger backlog_items_set_updated_at before update on public.backlog_items
  for each row execute function public.set_updated_at();

alter table public.backlog_items enable row level security;
revoke all on public.backlog_items from anon;
create policy backlog_items_select_own on public.backlog_items for select to authenticated
  using (user_id = (select auth.uid()));
create policy backlog_items_insert_own on public.backlog_items for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy backlog_items_update_own on public.backlog_items for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy backlog_items_delete_own on public.backlog_items for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, insert, update, delete on public.backlog_items to authenticated;
grant all on public.backlog_items to service_role;

-- Owner guard: same function as every other table, now also covering backlog_items.
-- (CREATE OR REPLACE resets attributes, so security definer + search_path are restated.)
create or replace function public.guard_foreign_owners()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec jsonb := to_jsonb(new);
  col text;
  ref text;
  pairs text[][] := case tg_table_name
    when 'assets'               then array[['parent_id','public.assets']]
    when 'goal_assets'          then array[['goal_id','public.goals'],['asset_id','public.assets']]
    when 'kpis'                 then array[['asset_id','public.assets'],['goal_id','public.goals']]
    when 'kpi_readings'         then array[['kpi_id','public.kpis']]
    when 'projects'             then array[['asset_id','public.assets'],['goal_id','public.goals']]
    when 'tasks'                then array[['asset_id','public.assets'],['project_id','public.projects'],['carried_from','public.tasks']]
    when 'quarterly_objectives' then array[['asset_id','public.assets'],['goal_id','public.goals']]
    when 'monthly_plans'        then array[['asset_id','public.assets']]
    when 'weekly_priorities'    then array[['asset_id','public.assets']]
    when 'income_entries'       then array[['asset_id','public.assets']]
    when 'equity_stakes'        then array[['asset_id','public.assets']]
    when 'contacts'             then array[['asset_id','public.assets']]
    when 'journal_entries'      then array[['country_id','public.countries']]
    when 'decisions'            then array[['asset_id','public.assets']]
    when 'ideas'                then array[['promoted_asset_id','public.assets']]
    when 'backlog_items'        then array[['asset_id','public.assets'],['task_id','public.tasks']]
  end;
  i int;
begin
  if pairs is null then
    return new;
  end if;
  for i in 1 .. array_length(pairs, 1) loop
    col := pairs[i][1];
    ref := pairs[i][2];
    if tg_op = 'INSERT'
       or (rec ->> col) is distinct from (to_jsonb(old) ->> col)
       or new.user_id is distinct from old.user_id then
      perform public.assert_same_owner(ref::regclass, (rec ->> col)::uuid, new.user_id);
    end if;
  end loop;
  return new;
end;
$$;
revoke execute on function public.guard_foreign_owners() from public, anon, authenticated;

create trigger backlog_items_guard_owners before insert or update on public.backlog_items
  for each row execute function public.guard_foreign_owners();

-- ---------------------------------------------------------------------------
-- Idempotent seed additions
-- ---------------------------------------------------------------------------
create or replace function public.seed_user_extras(p_uid uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Only touch rows the user hasn't customised (label still the seeded default).
  update public.option_sets set label = 'Started'
    where user_id = p_uid and set_key = 'task_status' and value = 'in_progress' and label = 'In progress';

  insert into public.option_sets (user_id, set_key, value, label, color, sort)
  values (p_uid, 'task_status', 'partial', 'Partial', 'amber', 3)
  on conflict do nothing;

  -- Order: To do, Started, Partial, Done, Blocked, Carried (only if still the seeded order).
  update public.option_sets o set sort = s.sort
  from (values ('todo',1),('in_progress',2),('partial',3),('done',4),('blocked',5),('carried',6)) as s(value, sort)
  where o.user_id = p_uid and o.set_key = 'task_status' and o.value = s.value
    and not exists (
      select 1 from public.option_sets x
      where x.user_id = p_uid and x.set_key = 'task_status' and x.value not in ('todo','in_progress','partial','done','blocked','carried')
    );
end;
$$;
revoke execute on function public.seed_user_extras(uuid) from public, anon;
grant execute on function public.seed_user_extras(uuid) to authenticated;

-- A signed-in user may only run the extras for themselves.
create or replace function public.bootstrap_user()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_seeded_at timestamptz;
  v_ran boolean := false;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('bootstrap:' || v_uid::text, 0));

  insert into public.settings (user_id) values (v_uid) on conflict (user_id) do nothing;
  select seeded_at into v_seeded_at from public.settings where user_id = v_uid;

  if v_seeded_at is null then
    perform public.seed_user_data();
    update public.settings set seeded_at = now() where user_id = v_uid;
    v_ran := true;
  end if;

  perform public.seed_user_extras(v_uid);
  return jsonb_build_object('seeded_now', v_ran);
end;
$$;

-- Existing users get the extras now.
do $$
declare
  r record;
begin
  for r in select user_id from public.settings loop
    perform public.seed_user_extras(r.user_id);
  end loop;
end;
$$;

alter table public.tournaments
  add column updated_at timestamptz not null default now();

alter table public.teams
  add column is_active boolean not null default true,
  add column updated_at timestamptz not null default now();

alter table public.matches
  add column round_number integer not null default 1,
  add column updated_at timestamptz not null default now();

alter table public.matches
  add constraint matches_round_number_check check (round_number > 0);

create unique index if not exists tournaments_organization_name_season_key
  on public.tournaments (organization_id, name, season);

create unique index if not exists teams_organization_tournament_name_key
  on public.teams (organization_id, tournament_id, name);

create unique index if not exists teams_organization_tournament_short_name_key
  on public.teams (organization_id, tournament_id, short_name);

create index if not exists matches_live_tournament_kickoff_idx
  on public.matches (organization_id, tournament_id, kickoff_at)
  where status in ('live', 'halftime');

create index if not exists matches_upcoming_tournament_kickoff_idx
  on public.matches (organization_id, tournament_id, kickoff_at)
  where status = 'scheduled';

create index if not exists teams_active_tournament_idx
  on public.teams (organization_id, tournament_id)
  where is_active;

create index if not exists match_events_tournament_created_at_idx
  on public.match_events (organization_id, tournament_id, created_at desc);

create index if not exists match_events_tournament_event_type_idx
  on public.match_events (organization_id, tournament_id, event_type);

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all privileges on function public.set_updated_at() from public, anon, authenticated, service_role;

create trigger tournaments_set_updated_at
  before update on public.tournaments
  for each row
  execute function public.set_updated_at();

create trigger teams_set_updated_at
  before update on public.teams
  for each row
  execute function public.set_updated_at();

create trigger matches_set_updated_at
  before update on public.matches
  for each row
  execute function public.set_updated_at();

grant update (updated_at) on table public.tournaments to authenticated;
grant insert (is_active) on table public.teams to authenticated;
grant insert (round_number) on table public.matches to authenticated;
grant update (is_active, updated_at) on table public.teams to authenticated;
grant update (round_number, updated_at) on table public.matches to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'teams') then
      alter publication supabase_realtime add table public.teams;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tournaments') then
      alter publication supabase_realtime add table public.tournaments;
    end if;
  end if;
end;
$$;

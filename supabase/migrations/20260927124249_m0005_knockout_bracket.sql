create table public.bracket_nodes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  tournament_id uuid not null,
  stage text not null,
  slot_number integer not null,
  home_team_id uuid,
  away_team_id uuid,
  next_node_id uuid,
  next_slot text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bracket_nodes_organization_tournament_id_key unique (organization_id, tournament_id, id),
  constraint bracket_nodes_stage_slot_key unique (organization_id, tournament_id, stage, slot_number),
  constraint bracket_nodes_tournament_fkey foreign key (organization_id, tournament_id)
    references public.tournaments (organization_id, id)
    on delete cascade,
  constraint bracket_nodes_home_team_fkey foreign key (organization_id, tournament_id, home_team_id)
    references public.teams (organization_id, tournament_id, id)
    on delete restrict,
  constraint bracket_nodes_away_team_fkey foreign key (organization_id, tournament_id, away_team_id)
    references public.teams (organization_id, tournament_id, id)
    on delete restrict,
  constraint bracket_nodes_next_node_fkey foreign key (next_node_id)
    references public.bracket_nodes (id)
    on delete restrict,
  constraint bracket_nodes_stage_check check (
    stage in ('round_of_16', 'quarterfinal', 'semifinal', 'final')
  ),
  constraint bracket_nodes_slot_number_check check (slot_number > 0),
  constraint bracket_nodes_distinct_teams_check check (
    home_team_id is null or away_team_id is null or home_team_id <> away_team_id
  ),
  constraint bracket_nodes_next_link_check check (
    (next_node_id is null and next_slot is null)
    or (next_node_id is not null and next_slot in ('home', 'away'))
  )
);

create index bracket_nodes_tournament_stage_idx
  on public.bracket_nodes (organization_id, tournament_id, stage, slot_number);

create index bracket_nodes_next_node_idx
  on public.bracket_nodes (next_node_id)
  where next_node_id is not null;

create trigger bracket_nodes_set_updated_at
  before update on public.bracket_nodes
  for each row
  execute function public.set_updated_at();

alter table public.matches
  add column bracket_node_id uuid,
  add column winner_team_id uuid;

alter table public.matches
  add constraint matches_bracket_node_fkey foreign key (organization_id, tournament_id, bracket_node_id)
    references public.bracket_nodes (organization_id, tournament_id, id)
    on delete restrict,
  add constraint matches_winner_team_fkey foreign key (organization_id, tournament_id, winner_team_id)
    references public.teams (organization_id, tournament_id, id)
    on delete restrict,
  add constraint matches_winner_is_participant_check check (
    winner_team_id is null
    or winner_team_id = home_team_id
    or winner_team_id = away_team_id
  );

create unique index matches_bracket_node_key
  on public.matches (bracket_node_id)
  where bracket_node_id is not null;

create or replace function public.propagate_bracket_winner()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  current_node public.bracket_nodes%rowtype;
  target_node public.bracket_nodes%rowtype;
  downstream_match public.matches%rowtype;
  resolved_winner uuid;
  current_target_team uuid;
begin
  if new.bracket_node_id is null or new.status is distinct from 'completed'::public.match_status then
    return new;
  end if;

  select *
    into current_node
  from public.bracket_nodes
  where id = new.bracket_node_id
    and organization_id = new.organization_id
    and tournament_id = new.tournament_id;

  if not found then
    raise exception using
      errcode = '23514',
      constraint = 'matches_bracket_node_fkey',
      message = 'bracket_node_not_found_for_match';
  end if;

  if current_node.home_team_id is distinct from new.home_team_id
    or current_node.away_team_id is distinct from new.away_team_id then
    raise exception using
      errcode = '23514',
      constraint = 'matches_bracket_participants_check',
      message = 'match_teams_must_match_bracket_node';
  end if;

  resolved_winner := new.winner_team_id;

  if resolved_winner is null then
    if new.home_score > new.away_score then
      resolved_winner := new.home_team_id;
    elsif new.away_score > new.home_score then
      resolved_winner := new.away_team_id;
    else
      raise exception using
        errcode = '23514',
        constraint = 'matches_bracket_winner_required_check',
        message = 'bracket_match_requires_winner';
    end if;
  end if;

  if resolved_winner is distinct from new.home_team_id
    and resolved_winner is distinct from new.away_team_id then
    raise exception using
      errcode = '23514',
      constraint = 'matches_winner_is_participant_check',
      message = 'winner_must_be_match_participant';
  end if;

  new.winner_team_id := resolved_winner;

  if current_node.next_node_id is null then
    return new;
  end if;

  select *
    into target_node
  from public.bracket_nodes
  where id = current_node.next_node_id
    and organization_id = new.organization_id
    and tournament_id = new.tournament_id;

  if not found then
    raise exception using
      errcode = '23514',
      constraint = 'bracket_nodes_next_node_fkey',
      message = 'next_bracket_node_not_found';
  end if;

  current_target_team := case current_node.next_slot
    when 'home' then target_node.home_team_id
    when 'away' then target_node.away_team_id
    else null
  end;

  select *
    into downstream_match
  from public.matches
  where bracket_node_id = target_node.id
  limit 1;

  if found
    and downstream_match.status in (
      'live'::public.match_status,
      'halftime'::public.match_status,
      'completed'::public.match_status
    )
    and current_target_team is distinct from resolved_winner then
    raise exception using
      errcode = '23514',
      constraint = 'matches_downstream_bracket_started_check',
      message = 'downstream_bracket_match_already_started';
  end if;

  update public.bracket_nodes
  set
    home_team_id = case when current_node.next_slot = 'home' then resolved_winner else home_team_id end,
    away_team_id = case when current_node.next_slot = 'away' then resolved_winner else away_team_id end
  where id = target_node.id;

  update public.matches
  set
    home_team_id = case when current_node.next_slot = 'home' then resolved_winner else home_team_id end,
    away_team_id = case when current_node.next_slot = 'away' then resolved_winner else away_team_id end
  where bracket_node_id = target_node.id
    and status in ('scheduled'::public.match_status, 'cancelled'::public.match_status);

  return new;
end;
$$;

revoke all privileges on function public.propagate_bracket_winner() from public, anon, authenticated, service_role;

create trigger matches_propagate_bracket_winner
  before insert or update of status, home_score, away_score, winner_team_id
  on public.matches
  for each row
  execute function public.propagate_bracket_winner();

alter table public.bracket_nodes enable row level security;

create policy bracket_nodes_select_members
  on public.bracket_nodes
  for select
  to authenticated
  using (public.is_organization_member(organization_id));

create policy bracket_nodes_insert_admin
  on public.bracket_nodes
  for insert
  to authenticated
  with check (public.has_organization_role(organization_id, array['admin']::public.app_role[]));

create policy bracket_nodes_update_admin
  on public.bracket_nodes
  for update
  to authenticated
  using (public.has_organization_role(organization_id, array['admin']::public.app_role[]))
  with check (public.has_organization_role(organization_id, array['admin']::public.app_role[]));

create policy bracket_nodes_delete_admin
  on public.bracket_nodes
  for delete
  to authenticated
  using (public.has_organization_role(organization_id, array['admin']::public.app_role[]));

revoke all privileges on table public.bracket_nodes from public, anon;
grant select, insert, update, delete on table public.bracket_nodes to authenticated;

grant insert (bracket_node_id, winner_team_id) on table public.matches to authenticated;
grant update (bracket_node_id, winner_team_id) on table public.matches to authenticated;

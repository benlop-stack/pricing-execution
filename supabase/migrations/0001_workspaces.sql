-- Workspaces, members, invitations and saved per-workspace state.
--
-- One workspace per consulting client (plus sample workspaces). Every table has
-- row-level security: a user only ever sees rows of workspaces they belong to.
-- Tables are granted to `authenticated` explicitly; `anon` gets nothing.

-- ------------------------------------------------------------------ types

create type public.member_role as enum ('owner', 'analyst', 'manager', 'rep', 'viewer');

-- ------------------------------------------------------------------ tables

create table public.workspaces (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 120),
  industry    text,
  -- where the pricing data comes from: the bundled sample, uploaded files, or nothing yet
  data_source text not null default 'none' check (data_source in ('sample', 'uploaded', 'none')),
  created_by  uuid not null default auth.uid() references auth.users (id),
  created_at  timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  role         public.member_role not null,
  email        text not null,          -- copy, so members can see who else is in the workspace
  rep_id       text,                   -- links a rep login to their accounts
  created_at   timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index on public.workspace_members (user_id);

create table public.workspace_invites (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email        text not null check (email = lower(email) and position('@' in email) > 1),
  role         public.member_role not null,
  invited_by   uuid not null default auth.uid() references auth.users (id),
  created_at   timestamptz not null default now(),
  accepted_at  timestamptz,
  unique (workspace_id, email)
);

-- Opportunity Cards a workspace has dismissed. `opportunity_key` is stable across data refreshes.
create table public.opportunity_states (
  workspace_id    uuid not null references public.workspaces (id) on delete cascade,
  opportunity_key text not null,
  status          text not null check (status in ('dismissed')),
  updated_by      uuid not null default auth.uid() references auth.users (id),
  updated_at      timestamptz not null default now(),
  primary key (workspace_id, opportunity_key)
);

-- Lever settings per scenario, shared by everyone in the workspace.
create table public.scenario_settings (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  scenario_key text not null,
  levers       jsonb not null,
  updated_by   uuid not null default auth.uid() references auth.users (id),
  updated_at   timestamptz not null default now(),
  primary key (workspace_id, scenario_key)
);

-- ------------------------------------------------------------------ helpers
-- security definer so policies can check membership without recursing into RLS.

create function public.workspace_role(ws uuid)
returns public.member_role
language sql stable security definer set search_path = ''
as $$
  select role from public.workspace_members where workspace_id = ws and user_id = auth.uid()
$$;

create function public.is_member(ws uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.workspace_role(ws) is not null
$$;

create function public.can_edit(ws uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.workspace_role(ws) in ('owner', 'analyst', 'manager'), false)
$$;

create function public.is_owner(ws uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.workspace_role(ws) = 'owner', false)
$$;

-- The creator of a workspace becomes its owner.
create function public.add_workspace_owner()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.workspace_members (workspace_id, user_id, role, email)
  values (new.id, new.created_by, 'owner', coalesce((select email from auth.users where id = new.created_by), ''));
  return new;
end
$$;
create trigger workspaces_add_owner after insert on public.workspaces
  for each row execute function public.add_workspace_owner();

-- Join every workspace this user's (confirmed) email was invited to. Called after sign-in.
create function public.accept_invites()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  me    uuid := auth.uid();
  addr  text;
  n     integer;
begin
  select lower(email) into addr from auth.users where id = me and email_confirmed_at is not null;
  if addr is null then return 0; end if;

  insert into public.workspace_members (workspace_id, user_id, role, email)
  select i.workspace_id, me, i.role, addr
  from public.workspace_invites i
  where i.email = addr and i.accepted_at is null
  on conflict (workspace_id, user_id) do nothing;
  get diagnostics n = row_count;

  update public.workspace_invites set accepted_at = now()
  where email = addr and accepted_at is null;
  return n;
end
$$;

-- An owner can't remove or demote the last owner.
create function public.keep_an_owner()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.role = 'owner'
     and (tg_op = 'DELETE' or new.role <> 'owner')
     and not exists (
       select 1 from public.workspace_members
       where workspace_id = old.workspace_id and role = 'owner' and user_id <> old.user_id
     )
     and exists (select 1 from public.workspaces where id = old.workspace_id)
  then
    raise exception 'A workspace needs at least one owner';
  end if;
  return coalesce(new, old);
end
$$;
create trigger workspace_members_keep_owner before update or delete on public.workspace_members
  for each row execute function public.keep_an_owner();

-- ------------------------------------------------------------------ row-level security

alter table public.workspaces          enable row level security;
alter table public.workspace_members   enable row level security;
alter table public.workspace_invites   enable row level security;
alter table public.opportunity_states  enable row level security;
alter table public.scenario_settings   enable row level security;

-- workspaces
-- (creators too: the owner row is added by a trigger after the insert returns)
create policy "members see their workspaces" on public.workspaces
  for select to authenticated using (public.is_member(id) or created_by = auth.uid());
create policy "anyone signed in can create a workspace" on public.workspaces
  for insert to authenticated with check (created_by = auth.uid());
create policy "owners rename workspaces" on public.workspaces
  for update to authenticated using (public.is_owner(id)) with check (public.is_owner(id));
create policy "owners delete workspaces" on public.workspaces
  for delete to authenticated using (public.is_owner(id));

-- members
create policy "members see each other" on public.workspace_members
  for select to authenticated using (public.is_member(workspace_id));
create policy "owners change roles" on public.workspace_members
  for update to authenticated using (public.is_owner(workspace_id)) with check (public.is_owner(workspace_id));
create policy "owners remove members, anyone can leave" on public.workspace_members
  for delete to authenticated using (public.is_owner(workspace_id) or user_id = auth.uid());

-- invites
create policy "owners see invites" on public.workspace_invites
  for select to authenticated using (public.is_owner(workspace_id));
create policy "owners invite" on public.workspace_invites
  for insert to authenticated with check (public.is_owner(workspace_id) and invited_by = auth.uid());
create policy "owners cancel invites" on public.workspace_invites
  for delete to authenticated using (public.is_owner(workspace_id));

-- opportunity states and scenario settings: members read, editors write
create policy "members read" on public.opportunity_states
  for select to authenticated using (public.is_member(workspace_id));
create policy "editors write" on public.opportunity_states
  for all to authenticated using (public.can_edit(workspace_id)) with check (public.can_edit(workspace_id));

create policy "members read" on public.scenario_settings
  for select to authenticated using (public.is_member(workspace_id));
create policy "editors write" on public.scenario_settings
  for all to authenticated using (public.can_edit(workspace_id)) with check (public.can_edit(workspace_id));

-- ------------------------------------------------------------------ grants

revoke all on public.workspaces, public.workspace_members, public.workspace_invites,
              public.opportunity_states, public.scenario_settings from anon;
grant select, insert, update, delete on public.workspaces, public.workspace_members, public.workspace_invites,
                                        public.opportunity_states, public.scenario_settings to authenticated;
grant usage on type public.member_role to authenticated;

revoke execute on function public.workspace_role(uuid), public.is_member(uuid), public.can_edit(uuid),
                           public.is_owner(uuid), public.accept_invites() from public, anon;
grant execute on function public.workspace_role(uuid), public.is_member(uuid), public.can_edit(uuid),
                          public.is_owner(uuid), public.accept_invites() to authenticated;
revoke execute on function public.add_workspace_owner(), public.keep_an_owner() from public, anon, authenticated;

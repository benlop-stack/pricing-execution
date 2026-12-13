-- Row-level security test. Runs as one DO block that always ends in an exception,
-- so nothing it creates is kept. Success = the error message 'ALL_RLS_TESTS_PASSED'.
do $$
declare
  a uuid := gen_random_uuid();  -- owner
  b uuid := gen_random_uuid();  -- outsider
  c uuid := gen_random_uuid();  -- invited analyst
  w uuid;
  n int;
  failed boolean;
begin
  insert into auth.users (id, email, email_confirmed_at, aud, role, instance_id)
  values (a, 'owner@test.invalid', now(), 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
         (b, 'outsider@test.invalid', now(), 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
         (c, 'analyst@test.invalid', now(), 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

  -- as the owner: create a workspace and invite the analyst
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  insert into public.workspaces (name, data_source) values ('Client X', 'sample') returning id into w;
  select count(*) into n from public.workspace_members where workspace_id = w and user_id = a and role = 'owner';
  if n <> 1 then raise exception 'FAIL: creator is not owner'; end if;
  insert into public.workspace_invites (workspace_id, email, role) values (w, 'analyst@test.invalid', 'analyst');
  insert into public.opportunity_states (workspace_id, opportunity_key, status) values (w, 'cost_push:x', 'dismissed');

  -- as the outsider: sees nothing, can't write
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  select count(*) into n from public.workspaces;               if n <> 0 then raise exception 'FAIL: outsider sees workspaces'; end if;
  select count(*) into n from public.workspace_members;        if n <> 0 then raise exception 'FAIL: outsider sees members'; end if;
  select count(*) into n from public.opportunity_states;       if n <> 0 then raise exception 'FAIL: outsider sees states'; end if;
  select count(*) into n from public.workspace_invites;        if n <> 0 then raise exception 'FAIL: outsider sees invites'; end if;
  failed := false;
  begin insert into public.scenario_settings (workspace_id, scenario_key, levers) values (w, 'k', '{}');
  exception when insufficient_privilege then failed := true; end;
  if not failed then raise exception 'FAIL: outsider wrote scenario settings'; end if;
  failed := false;
  begin insert into public.workspace_invites (workspace_id, email, role) values (w, 'outsider@test.invalid', 'owner');
  exception when insufficient_privilege then failed := true; end;
  if not failed then raise exception 'FAIL: outsider invited themselves'; end if;
  update public.workspaces set name = 'hacked' where id = w;
  delete from public.workspaces where id = w;
  select public.accept_invites() into n;                       if n <> 0 then raise exception 'FAIL: outsider accepted an invite'; end if;

  -- as the invited analyst: joins on accept, can edit state, can't manage the workspace
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  select count(*) into n from public.workspaces;               if n <> 0 then raise exception 'FAIL: invitee sees workspace before accepting'; end if;
  select public.accept_invites() into n;                       if n <> 1 then raise exception 'FAIL: invite not accepted (%)', n; end if;
  select count(*) into n from public.workspaces;               if n <> 1 then raise exception 'FAIL: analyst cannot see workspace'; end if;
  insert into public.scenario_settings (workspace_id, scenario_key, levers) values (w, 'k', '{"close":0.5}');
  select count(*) into n from public.workspace_invites;        if n <> 0 then raise exception 'FAIL: analyst sees invites'; end if;
  failed := false;
  begin insert into public.workspace_invites (workspace_id, email, role) values (w, 'friend@test.invalid', 'viewer');
  exception when insufficient_privilege then failed := true; end;
  if not failed then raise exception 'FAIL: analyst could invite'; end if;
  update public.workspace_members set role = 'owner' where workspace_id = w and user_id = c;
  delete from public.workspaces where id = w;

  -- back to the owner: nothing was changed by the others; the last owner can't leave
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  select count(*) into n from public.workspaces where id = w and name = 'Client X';
  if n <> 1 then raise exception 'FAIL: workspace renamed or deleted by a non-owner'; end if;
  select count(*) into n from public.workspace_members where workspace_id = w and role = 'owner';
  if n <> 1 then raise exception 'FAIL: analyst made themselves owner'; end if;
  failed := false;
  begin delete from public.workspace_members where workspace_id = w and user_id = a;
  exception when raise_exception then failed := true; end;
  if not failed then raise exception 'FAIL: last owner could leave'; end if;
  delete from public.workspaces where id = w;
  select count(*) into n from public.workspaces;               if n <> 0 then raise exception 'FAIL: owner could not delete'; end if;

  raise exception 'ALL_RLS_TESTS_PASSED';
end
$$;

-- Drop page (password gate) for restocks and drops. Run once in the Supabase SQL Editor (paste the
-- contents of this file), after privacy.sql. Safe to re-run: it keeps the current setting and password.
--
-- How it works:
--  * The owner turns the drop page on/off and sets its password on the admin page ("Drop page" tab).
--  * While it is on, Cloudflare (worker.js) sends every visitor to /drop until they type the password.
--  * The password is checked here, never in the browser. Only a one-way hash of it is stored.
--  * A right password gets a pass (a long random code) that worker.js keeps in a cookie for 30 days.
--    Setting a new password makes a new pass, so everyone has to type the new one.
--  * Capital letters and spaces at the ends don't matter ("Hills" = "HILLS" = " hills ").
--  * Too many wrong tries are slowed down: 8 per visitor and 300 overall every 10 minutes.

create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.drop_gate (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default false,
  pass_hash text,                                   -- bcrypt of lower(trim(password))
  token text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  updated_at timestamptz not null default now(),
  updated_by text
);
insert into private.drop_gate (id) values (1) on conflict (id) do nothing;

create table if not exists private.drop_tries (
  at timestamptz not null default now(),
  client text not null
);
create index if not exists drop_tries_at on private.drop_tries (at);

-- For worker.js (anyone may ask): is the gate on, and the SHA-256 of the current pass.
-- Knowing the hash does not let anyone make a pass.
create or replace function public.drop_gate_state()
returns jsonb language sql stable security definer set search_path = public, private as $$
  select jsonb_build_object(
    'on', g.enabled and g.pass_hash is not null,
    'h', encode(extensions.digest(g.token, 'sha256'), 'hex'))
  from private.drop_gate g where g.id = 1;
$$;

-- For worker.js: check a password. Returns {"ok":true,"pass":"…"}, {"ok":false} or {"ok":false,"slow":true}.
-- p_client is a hash of the visitor's IP address made by worker.js (only used to count tries).
create or replace function public.drop_gate_enter(p_password text, p_client text default '')
returns jsonb language plpgsql volatile security definer set search_path = public, private as $$
declare
  g private.drop_gate;
  who text := left(coalesce(nullif(p_client, ''), 'unknown'), 80);
begin
  select * into g from private.drop_gate where id = 1;
  if g.pass_hash is null then return jsonb_build_object('ok', false); end if;
  delete from private.drop_tries where at < now() - interval '1 day';
  if (select count(*) from private.drop_tries where client = who and at > now() - interval '10 minutes') >= 8
     or (select count(*) from private.drop_tries where at > now() - interval '10 minutes') >= 300 then
    return jsonb_build_object('ok', false, 'slow', true);
  end if;
  if char_length(coalesce(p_password, '')) between 1 and 200
     and extensions.crypt(lower(btrim(p_password)), g.pass_hash) = g.pass_hash then
    return jsonb_build_object('ok', true, 'pass', g.token);
  end if;
  insert into private.drop_tries (client) values (who);
  return jsonb_build_object('ok', false);
end;
$$;

-- For the admin page: current setting (never the password itself)
create or replace function public.admin_drop_gate()
returns jsonb language plpgsql stable security definer set search_path = public, private as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  return (select jsonb_build_object('enabled', enabled, 'has_password', pass_hash is not null,
    'updated_at', updated_at, 'updated_by', updated_by) from private.drop_gate where id = 1);
end;
$$;

-- For the admin page: turn on/off and/or set a new password (null or '' = keep the current one)
create or replace function public.admin_set_drop_gate(p_enabled boolean, p_password text default null)
returns jsonb language plpgsql volatile security definer set search_path = public, private as $$
declare
  g private.drop_gate;
  me text := (select email from auth.users where id = auth.uid());
  pw text := btrim(coalesce(p_password, ''));
  what jsonb := '{}';
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  select * into g from private.drop_gate where id = 1 for update;
  if pw <> '' then
    if char_length(pw) < 4 then raise exception 'The password needs at least 4 characters.'; end if;
    if char_length(pw) > 100 then raise exception 'The password can be 100 characters at most.'; end if;
    g.pass_hash := extensions.crypt(lower(pw), extensions.gen_salt('bf', 10));
    g.token := encode(extensions.gen_random_bytes(32), 'hex');  -- everyone types the new password
    what := what || '{"password": {"from": "…", "to": "new password"}}';
    delete from private.drop_tries;
  end if;
  if coalesce(p_enabled, false) and g.pass_hash is null then raise exception 'Set a password first.'; end if;
  if g.enabled is distinct from coalesce(p_enabled, false) then
    what := what || jsonb_build_object('enabled', jsonb_build_object('from', g.enabled, 'to', coalesce(p_enabled, false)));
  end if;
  update private.drop_gate set enabled = coalesce(p_enabled, false), pass_hash = g.pass_hash, token = g.token,
    updated_at = now(), updated_by = me where id = 1;
  if what <> '{}' then
    insert into public.admin_log (email, action, target, changes, by_owner)
    values (me, 'update drop_page', 'drop page', what, public.is_owner());
  end if;
  return public.admin_drop_gate();
end;
$$;

revoke all on table private.drop_gate, private.drop_tries from public, anon, authenticated;
revoke all on function public.drop_gate_state(), public.drop_gate_enter(text, text),
  public.admin_drop_gate(), public.admin_set_drop_gate(boolean, text) from public;
grant execute on function public.drop_gate_state(), public.drop_gate_enter(text, text) to anon, authenticated;
grant execute on function public.admin_drop_gate(), public.admin_set_drop_gate(boolean, text) to authenticated;

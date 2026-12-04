-- Cronograma GQ 2027 · banco no Supabase
-- Regras no servidor (RLS): só membros cadastrados leem; só o dono altera eventos;
-- colaboradores enviam solicitações; visitantes sem cadastro não veem nada.

create table if not exists public.members (
  email      text primary key check (email = lower(email)),
  name       text,
  role       text not null default 'requester' check (role in ('owner','requester','viewer')),
  user_id    uuid unique references auth.users(id) on delete set null,
  invited_at timestamptz not null default now(),
  last_seen  timestamptz
);
create table if not exists public.events (
  id         text primary key,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.requests (
  uid        uuid primary key references auth.users(id) on delete cascade,
  items      jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.meta (
  key   text primary key,
  value jsonb not null
);
create table if not exists public.access_requests (
  email text primary key,
  name  text,
  at    timestamptz not null default now()
);
-- segredo da exportação diária (sem políticas: só funções do servidor leem)
create table if not exists public.secrets (
  key   text primary key,
  value text not null
);

create or replace function public.jwt_email() returns text
  language sql stable as $$ select lower(coalesce(auth.jwt()->>'email','')) $$;
create or replace function public.my_role() returns text
  language sql stable security definer set search_path = public as $$
  select role from members where email = jwt_email() $$;
create or replace function public.is_member() returns boolean
  language sql stable security definer set search_path = public as $$ select my_role() is not null $$;
create or replace function public.is_owner() returns boolean
  language sql stable security definer set search_path = public as $$ select coalesce(my_role() = 'owner', false) $$;

-- chamado ao entrar: liga a conta ao cadastro e devolve o papel
create or replace function public.claim_member() returns json
  language plpgsql security definer set search_path = public as $$
declare r members;
begin
  update members set user_id = auth.uid(), last_seen = now()
   where email = jwt_email() returning * into r;
  if r.email is null then return null; end if;
  return json_build_object('role', r.role, 'name', r.name, 'email', r.email);
end $$;

-- nomes de quem alterou/pediu (sem expor e-mails a quem não é dono)
create or replace function public.member_names(ids uuid[]) returns table(user_id uuid, name text)
  language sql stable security definer set search_path = public as $$
  select m.user_id, coalesce(m.name, split_part(m.email,'@',1)) from members m
   where is_member() and m.user_id = any(ids) $$;

-- exportação para a tarefa diária (Outlook + Slack), protegida por token
create or replace function public.export_events(p_token text) returns json
  language plpgsql stable security definer set search_path = public as $$
begin
  if p_token is null or p_token <> (select value from secrets where key = 'export_token') then
    raise exception 'token inválido';
  end if;
  return json_build_object(
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', id) || data order by id), '[]'::jsonb) from events),
    'meta', (select value from meta where key = 'static'),
    'topics', (select value from meta where key = 'topics'),
    'pending', (select coalesce(sum((select count(*) from jsonb_array_elements(items) x where x->>'status' = 'pending')), 0) from requests),
    'access_requests', (select count(*) from access_requests)
  );
end $$;

alter table public.members enable row level security;
alter table public.events enable row level security;
alter table public.requests enable row level security;
alter table public.meta enable row level security;
alter table public.access_requests enable row level security;
alter table public.secrets enable row level security;

drop policy if exists ev_read on public.events;
drop policy if exists ev_write on public.events;
create policy ev_read  on public.events for select using (is_member());
create policy ev_write on public.events for all using (is_owner()) with check (is_owner());

drop policy if exists meta_read on public.meta;
drop policy if exists meta_write on public.meta;
create policy meta_read  on public.meta for select using (is_member());
create policy meta_write on public.meta for all using (is_owner()) with check (is_owner());

drop policy if exists mem_read on public.members;
drop policy if exists mem_write on public.members;
create policy mem_read  on public.members for select using (is_owner() or email = jwt_email());
create policy mem_write on public.members for all using (is_owner()) with check (is_owner());

drop policy if exists req_read on public.requests;
drop policy if exists req_insert on public.requests;
drop policy if exists req_update on public.requests;
create policy req_read   on public.requests for select using (is_owner() or (uid = auth.uid() and is_member()));
create policy req_insert on public.requests for insert with check (is_owner() or (uid = auth.uid() and my_role() = 'requester'));
create policy req_update on public.requests for update
  using (is_owner() or (uid = auth.uid() and my_role() = 'requester'))
  with check (is_owner() or (uid = auth.uid() and my_role() = 'requester'));

drop policy if exists acc_insert on public.access_requests;
drop policy if exists acc_owner on public.access_requests;
create policy acc_insert on public.access_requests for insert with check (email = jwt_email());
create policy acc_owner  on public.access_requests for all using (is_owner()) with check (is_owner());

-- acesso pela API: só usuários logados, sempre filtrado pelas políticas acima
revoke all on public.members, public.events, public.requests, public.meta, public.access_requests, public.secrets from anon, authenticated;
grant select, insert, update, delete on public.members, public.events, public.requests, public.meta, public.access_requests to authenticated;
grant usage on schema public to anon, authenticated;
grant execute on function public.export_events(text) to anon, authenticated;
grant execute on function public.claim_member(), public.member_names(uuid[]) to authenticated;

-- o dono do sistema é cadastrado no seed.sql (fora do repositório)
-- Acesso por unidade: o dono escolhe, para cada pessoa, quais unidades ela vê (várias).
-- topic_edit = true -> a pessoa pode trocar o tópico de eventos que ela vê (o dono sempre pode)
alter table public.members add column if not exists topic_edit boolean not null default false;

create or replace function public.set_event_topic(p_id text, p_t text) returns void
  language plpgsql security definer set search_path = public as $$
begin
  if not (is_owner() or exists (select 1 from members where email = jwt_email() and topic_edit)) then
    raise exception 'sem permissão para mudar o tópico';
  end if;
  if not (p_t in ('CERT','CLI','AI','FOR','PVI','TRE')
          or coalesce((select value from meta where key = 'topics') ? p_t, false)) then
    raise exception 'tópico inexistente';
  end if;
  update events
     set data = data || jsonb_build_object('t', p_t, 'by', auth.uid()::text,
                 'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
         updated_at = now()
   where id = p_id and can_see_unit(data->>'u');
  if not found then raise exception 'evento não encontrado'; end if;
end $$;
revoke all on function public.set_event_topic(text, text) from public, anon;
grant execute on function public.set_event_topic(text, text) to authenticated;

-- trips = true -> a pessoa vê as viagens (o dono sempre vê)
alter table public.members add column if not exists trips boolean not null default false;
-- units = null  -> todas as unidades;  units = '{VIN,FSA}' -> só essas.
alter table public.members add column if not exists units text[];

create or replace function public.my_units() returns text[]
  language sql stable security definer set search_path = public as $$
  select units from members where email = jwt_email() $$;

create or replace function public.can_see_unit(u text) returns boolean
  language sql stable security definer set search_path = public as $$
  select is_owner() or (is_member() and (my_units() is null or u = any(my_units()))) $$;

drop policy if exists ev_read on public.events;
create policy ev_read on public.events for select using (can_see_unit(data->>'u'));

create or replace function public.claim_member() returns json
  language plpgsql security definer set search_path = public as $$
declare r members;
begin
  update members set user_id = auth.uid(), last_seen = now()
   where email = jwt_email() returning * into r;
  if r.email is null then return null; end if;
  return json_build_object('role', r.role, 'name', r.name, 'email', r.email, 'units', r.units, 'trips', r.trips, 'topic_edit', r.topic_edit);
end $$;
grant execute on function public.claim_member(), public.my_units(), public.can_see_unit(text) to authenticated;
-- topics = null -> todos os tópicos;  topics = '{TRE,AI}' -> só esses (viagens seguem a opção "trips")
alter table public.members add column if not exists topics text[];

create or replace function public.my_topics() returns text[]
  language sql stable security definer set search_path = public as $$
  select topics from members where email = jwt_email() $$;

create or replace function public.can_see_event(d jsonb) returns boolean
  language sql stable security definer set search_path = public as $$
  select is_owner() or (can_see_unit(d->>'u')
     and (d->>'t' = 'VIA' or my_topics() is null or cardinality(my_topics()) = 0 or d->>'t' = any(my_topics()))) $$;

drop policy if exists ev_read on public.events;
create policy ev_read on public.events for select using (can_see_event(data));
grant execute on function public.my_topics(), public.can_see_event(jsonb) to authenticated;

create or replace function public.claim_member() returns json
  language plpgsql security definer set search_path = public as $$
declare r members;
begin
  update members set user_id = auth.uid(), last_seen = now()
   where email = jwt_email() returning * into r;
  if r.email is null then return null; end if;
  return json_build_object('role', r.role, 'name', r.name, 'email', r.email, 'units', r.units, 'topics', r.topics, 'trips', r.trips, 'topic_edit', r.topic_edit);
end $$;
grant execute on function public.claim_member() to authenticated;
-- statuses = null -> todos;  '{Planejado,Em andamento}' -> só esses
alter table public.members add column if not exists statuses text[];

create or replace function public.my_statuses() returns text[]
  language sql stable security definer set search_path = public as $$
  select statuses from members where email = jwt_email() $$;

create or replace function public.can_see_event(d jsonb) returns boolean
  language sql stable security definer set search_path = public as $$
  select is_owner() or (can_see_unit(d->>'u')
     and (d->>'t' = 'VIA' or my_topics() is null or cardinality(my_topics()) = 0 or d->>'t' = any(my_topics()))
     and (my_statuses() is null or cardinality(my_statuses()) = 0 or coalesce(nullif(d->>'st',''),'Planejado') = any(my_statuses()))) $$;
grant execute on function public.my_statuses() to authenticated;

create or replace function public.claim_member() returns json
  language plpgsql security definer set search_path = public as $$
declare r members;
begin
  update members set user_id = auth.uid(), last_seen = now()
   where email = jwt_email() returning * into r;
  if r.email is null then return null; end if;
  return json_build_object('role', r.role, 'name', r.name, 'email', r.email, 'units', r.units, 'topics', r.topics, 'statuses', r.statuses, 'trips', r.trips, 'topic_edit', r.topic_edit);
end $$;
grant execute on function public.claim_member() to authenticated;
select 'ok' as unidades;

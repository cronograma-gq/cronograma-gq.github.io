-- Acesso por unidade: o dono escolhe, para cada pessoa, quais unidades ela vê (várias).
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
  return json_build_object('role', r.role, 'name', r.name, 'email', r.email, 'units', r.units);
end $$;
grant execute on function public.claim_member(), public.my_units(), public.can_see_unit(text) to authenticated;
select 'ok' as unidades;

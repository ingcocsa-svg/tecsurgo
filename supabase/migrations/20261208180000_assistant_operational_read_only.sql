-- Operational assistants consult reports without modifying their state.
begin;
set local lock_timeout='5s';
set local statement_timeout='20s';

create policy records_assistant_no_update on public.work_records
 as restrictive for update to authenticated
 using (not (select tareo360_user_admin.is_assistant_in_department(null::uuid)))
 with check (not (select tareo360_user_admin.is_assistant_in_department(null::uuid)));

-- Also enforce read-only access inside existing SECURITY DEFINER review RPCs.
create function tareo360_user_admin.guard_assistant_operational_write()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tareo360_user_admin.is_assistant_in_department(null::uuid) then
  raise exception 'El asistente operativo tiene acceso de solo lectura' using errcode='42501';
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end
$$;
revoke all on function tareo360_user_admin.guard_assistant_operational_write() from public,anon,authenticated;
create trigger record_00_assistant_read_only
 before insert or update or delete on public.work_records
 for each row execute function tareo360_user_admin.guard_assistant_operational_write();
notify pgrst,'reload schema';
commit;

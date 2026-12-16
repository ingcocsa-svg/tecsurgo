set local lock_timeout='3s';
create table public.assistant_reviews(
 assistant_id uuid references public.profiles(id) on delete cascade,
 department_id uuid references public.departments(id) on delete cascade,
 granted_at timestamptz not null default now(), granted_by uuid default auth.uid(),
 primary key(assistant_id,department_id));
alter table public.assistant_reviews enable row level security;
revoke all on public.assistant_reviews from public,anon,authenticated;
grant select,delete,insert(assistant_id,department_id) on public.assistant_reviews to authenticated;
create policy read_grants on public.assistant_reviews for select to authenticated using(assistant_id=auth.uid() or tareo_private.is_admin());
create policy grant_review on public.assistant_reviews for insert to authenticated with check(tareo_private.is_admin() and exists(select 1 from public.profiles p where p.id=assistant_id and p.active and p.approval_status='approved' and p.role='asistente_operativo') and exists(select 1 from public.departments d where d.id=department_id and d.active));
create policy revoke_review on public.assistant_reviews for delete to authenticated using(tareo_private.is_admin());
create function tareo360_team.assistant_review(dep uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.assistant_reviews g join public.profiles p on p.id=g.assistant_id join public.departments d on d.id=g.department_id where g.assistant_id=auth.uid() and g.department_id=dep and d.active and p.active and p.approval_status='approved' and p.role='asistente_operativo')$$;
revoke all on function tareo360_team.assistant_review(uuid) from public,anon;
grant execute on function tareo360_team.assistant_review(uuid) to authenticated;
do $policy$
declare x record; extra text; chk text;
begin
for x in select * from pg_policies where schemaname='public' and ((tablename='profiles' and cmd='SELECT') or (tablename='work_records' and policyname in ('records_department_guard','records_department_read','records_assigned_team_read','records_assigned_team_update','records_assistant_no_update','records_update','records_update_role_guard'))) loop
extra:=case when x.tablename='profiles' then 'active and role=''supervisor'' and approval_status=''approved'' and ' when x.cmd='UPDATE' then 'kind in (''salida'',''acompanamiento'') and ' else 'kind in (''salida'',''acompanamiento'',''tareo'') and ' end || 'department_id in (select g.department_id from public.assistant_reviews g where g.assistant_id=auth.uid() and tareo360_team.assistant_review(g.department_id))';
chk:=case when x.with_check is null then '' else format(' with check ((%s) or (%s))',x.with_check,extra) end;
execute format('alter policy %I on public.%I using ((%s) or (%s))%s',x.policyname,x.tablename,x.qual,extra,chk);
end loop;
end $policy$;
create or replace function tareo360_user_admin.guard_assistant_operational_write() returns trigger language plpgsql set search_path='' as $$
begin
 if tareo360_user_admin.is_assistant_in_department(null::uuid) then
 if tg_op<>'UPDATE' then raise exception 'Solo se permite observar' using errcode='42501';end if;
 if not tareo360_team.assistant_review(old.department_id) or old.owner_id=auth.uid() or old.status is distinct from 'enviado' or new.status is distinct from 'observado' or length(btrim(coalesce(new.review_comment,'')))<10 or old.kind not in ('tareo','salida','acompanamiento') or (to_jsonb(new)-array['status','review_comment']) is distinct from (to_jsonb(old)-array['status','review_comment']) then raise exception 'Solo se permite observar envíos autorizados con motivo' using errcode='42501';end if;
 end if;
 if tg_op='DELETE' then return old;end if; return new;
end $$;
do $patch$
declare x record;src text;
begin
for x in select * from (values
('tareo360_execution.guard_activity()','new.owner_id=actor.id or new.department_id is distinct from actor.department_id or new.status','new.owner_id=actor.id or not tareo360_team.assistant_review(new.department_id) or new.status'),
('tareo_private.prevent_unauthorized_record_change()','new.owner_id=auth.uid() or new.department_id is distinct from editor_dept or new.status','new.owner_id=auth.uid() or not tareo360_team.assistant_review(new.department_id) or new.status'),
('tareo_private.guard_operational_owner_edit()','not (tareo360_team.can_access_record(old.owner_id','not (tareo360_team.assistant_review(old.department_id) or tareo360_team.can_access_record(old.owner_id'),
('public.review_tareo_journey(uuid,date,text,text,jsonb,bigint)','tareo360_team.can_access_record(r.owner_id,r.department_id,r.work_date,true)','tareo360_team.assistant_review(r.department_id) or tareo360_team.can_access_record(r.owner_id,r.department_id,r.work_date,true)')
) v(fn,prev,repl) loop
src:=pg_get_functiondef(x.fn::regprocedure);
if strpos(src,x.prev)=0 then raise exception 'Unexpected definition %',x.fn; end if;
execute replace(src,x.prev,x.repl);
end loop;
end $patch$;
create function tareo360_team.clear_assistant_reviews() returns trigger language plpgsql security definer set search_path='' as $body$
begin
 delete from public.assistant_reviews where assistant_id=old.id;
 return new;
end $body$;
revoke all on function tareo360_team.clear_assistant_reviews() from public,anon,authenticated;
create trigger clear_assistant_reviews after update on public.profiles for each row when (old.role='asistente_operativo' and (new.role is distinct from old.role or new.department_id is distinct from old.department_id or not new.active or new.approval_status is distinct from 'approved')) execute function tareo360_team.clear_assistant_reviews();
notify pgrst,'reload schema';
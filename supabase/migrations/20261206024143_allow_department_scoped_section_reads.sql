-- Let approved users resolve section names within their own department.
-- Administrators retain their existing global read policy.
begin;
set local lock_timeout='5s';
set local statement_timeout='20s';

drop policy if exists organizational_sections_department_read on public.organizational_sections;
create policy organizational_sections_department_read
 on public.organizational_sections
 for select to authenticated
 using (
  exists (
   select 1 from public.profiles actor
   where actor.id=(select auth.uid())
    and actor.active
    and actor.approval_status='approved'
    and actor.department_id=organizational_sections.department_id
  )
 );

notify pgrst,'reload schema';
commit;

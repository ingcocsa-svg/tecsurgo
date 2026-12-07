-- Permit an explicit audit event when administrators complete a legacy section assignment.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

alter table public.user_registration_audit
 drop constraint if exists user_registration_audit_action_check;
alter table public.user_registration_audit
 add constraint user_registration_audit_action_check
 check(action in ('save','submit','observe','verify','assign_section'));

notify pgrst,'reload schema';
commit;

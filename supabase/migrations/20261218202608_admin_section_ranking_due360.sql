begin;
CREATE OR REPLACE FUNCTION public.admin_section_ranking_due360(p_month date,p_department uuid,p_section uuid)
 RETURNS TABLE(nombre text, propio boolean, modulo text, registros integer, meta integer, exigible integer, corte date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 a public.profiles;
 m date:=date_trunc('month',p_month)::date;
 q date:=date_trunc('quarter',p_month)::date;
 today date:=(now() at time zone 'America/Lima')::date;
 y int:=extract(year from m);
 b int:=y/100;
 c int:=y%100;
 h int:=(19*(y%19)+b-b/4-(b-(b+8)/25+1)/3+15)%30;
 l int:=(32+2*(b%4)+2*(c/4)-h-c%4)%7;
 n int:=h+l-7*((y%19+11*h+22*l)/451)+114;
 easter date:=make_date(y,n/31,n%31+1);
cutoff date:=least(today,(m+interval '1 month - 1 day')::date);
begin
 select * into a from public.profiles where id=auth.uid() and active and approval_status='approved';
 if a.id is null or a.role is distinct from 'admin' or p_section is null or p_department is null or m is null or m>today then return; end if;
 return query
 with team as materialized (
 select id,full_name from public.profiles where active and approval_status='approved'
 and role='supervisor' and section_id=p_section and department_id=p_department
 ), entries as materialized (
 select * from goal360.entry where d>=q and d<q+interval '3 months'
 ), calendar as (
 select dt::date d,coalesce((select val='Laborable' from entries where k='calendar' and d=dt limit 1),
 extract(isodow from dt)<=5 and dt::date not in (easter-2,easter-3)
 and to_char(dt,'MM-DD') not in ('01-01','05-01','06-07','06-29','07-23','07-28','07-29','08-06','08-30','10-08','11-01','12-08','12-09','12-25')) work
 from generate_series(q::timestamp,q+interval '3 months - 1 day',interval '1 day') dt
 ), eligible as (
 select t.id,t.full_name,cal.d,cal.work,cal.d>=m and cal.d<m+interval '1 month' in_month,
 cal.work and not exists(select from entries e where e.k='absence' and e.subject=t.id::text and e.d=cal.d) available
 from team t cross join calendar cal
 ), stats as (
 select id,full_name,count(*) filter(where work and in_month)::int total,
 count(*) filter(where available and in_month)::int valid,
 count(*) filter(where available and in_month and d<=cutoff) elapsed,
 count(*) filter(where available) qvalid,
 count(*) filter(where available and d<=cutoff) qelapsed
 from eligible group by id,full_name
 ), raw as (
 select r.owner_id id,r.kind::text kind,case when r.kind='tareo' then coalesce(r.jornada_date,r.work_date) else r.work_date end d
 from public.work_records r join team t on t.id=r.owner_id where r.status in ('enviado','aprobado')
 ), days as (
 select * from raw where d>=q and d<q+interval '3 months' and not exists(select from goal360.closed z where z.m=date_trunc('month',raw.d)::date)
 union all
 select t.id,item->>1,(item->>2)::date from goal360.closed z cross join lateral jsonb_array_elements(z.snapshot) item
 join team t on t.id::text=item->>0 where z.m>=q and z.m<q+interval '3 months'
 ), counts as (
 select r.id,r.kind,count(distinct r.d)::int sent from days r left join calendar cal using(d)
 where r.d<=cutoff and (r.kind='acompanamiento' or (cal.d>=m and cal.d<m+interval '1 month'))
 and (cal.work=false or not exists(select from entries e where e.subject=r.id::text and e.k='absence' and e.d=r.d))
 group by r.id,r.kind
 ), targets as (
 select s.*,v.kind,v.ord,coalesce(u.sent,0) sent,
 case rule.val when 'Porcentaje' then round(base*rule.amount/100.0)::int when 'Cantidad fija' then rule.amount
 when 'Reducción fija' then greatest(0,base-rule.amount) when 'Exoneración' then 0 else base end target
 from stats s cross join lateral (values ('tareo',1,s.total),('salida',2,s.total),('acompanamiento',3,12)) v(kind,ord,base)
 left join counts u on u.id=s.id and u.kind=v.kind
 left join lateral (select e.* from entries e where e.k='rule' and e.module=v.kind and e.d=case when v.ord=3 then q else m end
 and e.subject in(s.id::text,p_section::text,p_department::text,'*')
 order by case e.subject when s.id::text then 1 when p_section::text then 2 when p_department::text then 3 else 4 end limit 1) rule on true
 ), goals as (
 select x.*,
 case when x.ord=3 then greatest(0,x.target-coalesce((select amount from entries where k='review' and subject=x.id::text order by d limit 1),0))
 else least(x.valid,round(x.target*x.valid::numeric/nullif(x.total,0))::int) end goal
 from targets x)
 select x.full_name::text,false,x.kind,x.sent,x.goal,
 coalesce((x.goal * (case when ord=3 then qelapsed else elapsed end) / nullif(case when ord=3 then qvalid else valid end,0))::int,0),cutoff
 from goals x order by x.full_name,x.id,x.ord;
end $function$
;
revoke all on function public.admin_section_ranking_due360(date,uuid,uuid) from public,anon,authenticated;
grant execute on function public.admin_section_ranking_due360(date,uuid,uuid) to authenticated;
commit;

-- Read-only consolidation of posted accounting entries; no automatic posting.
create or replace function private.farmi_company_accounting_rows(p_workspaces jsonb,p_from date,p_to date,p_code text,p_offset integer)
returns jsonb language plpgsql stable set search_path='' as $$
declare w jsonb; chart jsonb; entries jsonb; a jsonb; e jsonb; l jsonb; deb numeric; cre numeric; ld numeric; lc numeric; issues jsonb:='[]'; result jsonb;
begin
 if jsonb_typeof(p_workspaces) is distinct from 'array' or p_from is null or p_to is null or p_from>p_to or not isfinite(p_from) or not isfinite(p_to) or p_offset is null or p_offset<0 or p_offset>10000000 or (p_code is not null and p_code !~ '^[0-9]{3,8}$') then raise exception 'Invalid accounting report inputs' using errcode='22023';end if;
 for w in select value from jsonb_array_elements(p_workspaces) loop
  begin
   chart:=coalesce(w->'state'->'accountingAccounts','[]');entries:=coalesce(w->'state'->'accountingEntries','[]');
   if jsonb_typeof(chart) is distinct from 'array' or jsonb_typeof(entries) is distinct from 'array' or nullif(w->>'ownerId','') is null then raise exception 'Invalid ledger arrays' using errcode='22023';end if;
   if exists(select 1 from jsonb_array_elements(chart) q group by q->>'code' having count(*)>1) or exists(select 1 from jsonb_array_elements(chart) q group by lower(btrim(q->>'name')) having count(*)>1) or exists(select 1 from jsonb_array_elements(entries) q group by q->>'id' having count(*)>1) then raise exception 'Duplicate local identifier' using errcode='22023';end if;
   for a in select value from jsonb_array_elements(chart) loop
    if jsonb_typeof(a->'id') is distinct from 'string' or coalesce(a->>'code','') !~ '^[0-9]{3,8}$' or a->>'id' is distinct from a->>'code' or nullif(btrim(a->>'name'),'') is null or coalesce(a->>'type','') not in ('Activo','Pasivo','Patrimonio','Ingreso','Costo','Gasto') or a->>'nature' is distinct from (case when a->>'type' in ('Activo','Costo','Gasto') then 'Deudora' else 'Acreedora' end) or jsonb_typeof(a->'active') is distinct from 'boolean' then raise exception 'Invalid account identity' using errcode='22023';end if;
   end loop;
   for e in select value from jsonb_array_elements(entries) loop
    if jsonb_typeof(e->'id') is distinct from 'string' or nullif(btrim(e->>'id'),'') is null or nullif(btrim(e->>'description'),'') is null or coalesce(e->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or private.farmi_audit_day(e->>'date') is null or e->>'status' is distinct from 'Contabilizado' or jsonb_typeof(e->'lines') is distinct from 'array' then raise exception 'Invalid posted entry' using errcode='22023';end if;
    if jsonb_array_length(e->'lines')<2 then raise exception 'Invalid entry lines' using errcode='22023';end if;
    deb:=0;cre:=0;
    for l in select value from jsonb_array_elements(e->'lines') loop
     if jsonb_typeof(l->'accountId') is distinct from 'string' or (select count(*) from jsonb_array_elements(chart) q where q->'id'=l->'accountId')<>1 then raise exception 'Entry account not found' using errcode='22023';end if;
     ld:=private.farmi_cash_report_money(l->'debit');lc:=private.farmi_cash_report_money(l->'credit');
     if (ld>0)=(lc>0) then raise exception 'Invalid entry line' using errcode='22023';end if;
     deb:=deb+ld;cre:=cre+lc;
    end loop;
    if deb<>cre or deb<=0 or deb*100>9007199254740991 then raise exception 'Entry not balanced' using errcode='22023';end if;
   end loop;
  exception when invalid_parameter_value or invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow then
   issues:=issues||jsonb_build_array(jsonb_build_object('kind','invalid_workspace_ledger','detail',coalesce(w->>'ownerLabel',w->>'ownerId','Cuenta desconocida')));
  end;
 end loop;
 if jsonb_array_length(issues)=0 then
  with catalogs as (select ws->>'ownerId' owner_id,q from jsonb_array_elements(p_workspaces) ws cross join lateral jsonb_array_elements(coalesce(ws->'state'->'accountingAccounts','[]')) q),
  posted as (select ws->>'ownerId' owner_id,q from jsonb_array_elements(p_workspaces) ws cross join lateral jsonb_array_elements(coalesce(ws->'state'->'accountingEntries','[]')) q),
  conflicts as (
   select 'account_code_conflict' kind,q->>'code' detail from catalogs group by q->>'code' having count(distinct jsonb_build_array(lower(btrim(q->>'name')),q->>'type',q->>'nature'))>1
   union all select 'account_name_conflict',lower(btrim(q->>'name')) from catalogs group by lower(btrim(q->>'name')) having count(distinct q->>'code')>1
   union all select 'duplicate_entry_id',q->>'id' from posted group by q->>'id' having count(*)>1
   union all select 'possible_duplicate_reference',lower(btrim(q->>'reference')) from posted where nullif(btrim(q->>'reference'),'') is not null and (q->>'date')::date<=p_to group by lower(btrim(q->>'reference')) having count(distinct owner_id)>1
  ) select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'detail',detail) order by kind,detail),'[]') into issues from conflicts;
 end if;
 if jsonb_array_length(issues)>0 then
  return jsonb_build_object('scope','company-accounting','from',p_from,'to',p_to,'code',p_code,'offset',p_offset,'workspaces',jsonb_array_length(p_workspaces),'issues',issues,'accounts','[]'::jsonb,'rows','[]'::jsonb,'totals',null,'lineCount',0);
 end if;
 with catalogs as (
  select q->>'code' code,min(btrim(q->>'name')) name,min(q->>'type') account_type,min(q->>'nature') nature,count(*) workspace_count,bool_or((q->>'active')::boolean) any_active
  from jsonb_array_elements(p_workspaces) ws cross join lateral jsonb_array_elements(coalesce(ws->'state'->'accountingAccounts','[]')) q group by q->>'code'
 ), posted as (
  select ws->>'ownerId' owner_id,ws->>'ownerLabel' owner_label,q->>'id' entry_id,(q->>'date')::date entry_date,q->>'description' description,q->>'reference' reference,q->'lines' lines
  from jsonb_array_elements(p_workspaces) ws cross join lateral jsonb_array_elements(coalesce(ws->'state'->'accountingEntries','[]')) q where (q->>'date')::date<=p_to
 ), lines as (
  select pe.owner_id,pe.owner_label,pe.entry_id,pe.entry_date,pe.description,pe.reference,x.item->>'accountId' code,x.item->>'description' line_description,(x.item->>'debit')::numeric debit,(x.item->>'credit')::numeric credit,x.ord
  from posted pe cross join lateral jsonb_array_elements(pe.lines) with ordinality x(item,ord)
 ), balances as (
  select c.code,c.name,c.account_type,c.nature,c.workspace_count,c.any_active,coalesce(sum(v.debit-v.credit) filter(where v.entry_date<p_from),0) opening_net,
   coalesce(sum(v.debit) filter(where v.entry_date>=p_from),0) debit,coalesce(sum(v.credit) filter(where v.entry_date>=p_from),0) credit
  from catalogs c left join lines v on v.code=c.code group by c.code,c.name,c.account_type,c.nature,c.workspace_count,c.any_active
 ), account_rows as (
  select *,opening_net+debit-credit closing_net from balances
 ), running as (
  select v.*,sum(v.debit-v.credit) over(partition by v.code order by v.entry_date,v.owner_id,v.entry_id,v.ord rows between unbounded preceding and current row) running_net from lines v
 ), filtered as (
  select * from running where entry_date>=p_from and (p_code is null or code=p_code)
 ), page as (
  select * from filtered order by entry_date,owner_id,entry_id,ord offset p_offset limit 100
 ), totals as (
  select coalesce(sum(debit),0) debit,coalesce(sum(credit),0) credit,
   coalesce(sum(greatest(opening_net,0)),0) opening_debit,coalesce(sum(greatest(-opening_net,0)),0) opening_credit,
   coalesce(sum(greatest(closing_net,0)),0) closing_debit,coalesce(sum(greatest(-closing_net,0)),0) closing_credit,
   coalesce(sum(credit-debit) filter(where account_type='Ingreso'),0) income,
   coalesce(sum(debit-credit) filter(where account_type='Costo'),0) costs,
   coalesce(sum(debit-credit) filter(where account_type='Gasto'),0) expenses from account_rows
 )
 select jsonb_build_object('scope','company-accounting','from',p_from,'to',p_to,'code',p_code,'offset',p_offset,'workspaces',jsonb_array_length(p_workspaces),'issues','[]'::jsonb,
 'accounts',(select coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'type',account_type,'nature',nature,'workspaces',workspace_count,'active',any_active,'openingDebit',greatest(opening_net,0),'openingCredit',greatest(-opening_net,0),'debit',debit,'credit',credit,'closingDebit',greatest(closing_net,0),'closingCredit',greatest(-closing_net,0)) order by code),'[]') from account_rows),
 'rows',(select coalesce(jsonb_agg(jsonb_build_object('ownerId',owner_id,'ownerLabel',owner_label,'entryId',entry_id,'date',entry_date,'description',description,'reference',reference,'code',code,'lineDescription',line_description,'debit',debit,'credit',credit,'ordinal',ord,'runningDebit',greatest(running_net,0),'runningCredit',greatest(-running_net,0)) order by entry_date,owner_id,entry_id,ord),'[]') from page),
 'lineCount',(select count(*) from filtered),'totals',to_jsonb(totals)||jsonb_build_object('entries',(select count(*) from posted where entry_date>=p_from),'result',income-costs-expenses))
 into result from totals;
 return result;
end $$;
revoke all on function private.farmi_company_accounting_rows(jsonb,date,date,text,integer) from public,anon,authenticated,service_role;

create or replace function public.farmi_company_accounting(p_from text,p_to text,p_code text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare meta jsonb; lo date; hi date; workspaces jsonb;
begin
 meta:=private.farmi_current_erp_access();
 if meta->>'farmi_role'<>'Administrador' and (meta->>'farmi_role' not in ('Supervisor','Finanzas') or not private.farmi_has_module(meta,array['finanzas']) or not private.farmi_has_module(meta,array['reportes']) or not private.farmi_has_module(meta,array['contabilidad'])) then raise exception 'Company accounting reporting permission required' using errcode='42501';end if;
 if p_from is null or p_to is null or p_from !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or p_to !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Invalid accounting dates' using errcode='22023';end if;
 lo:=private.farmi_audit_day(p_from);hi:=private.farmi_audit_day(p_to);
 if lo is null or hi is null or lo>hi or hi>(now() at time zone 'America/Tegucigalpa')::date then raise exception 'Invalid accounting range' using errcode='22023';end if;
 select coalesce(jsonb_agg(jsonb_build_object('ownerId',ws.user_id,'ownerLabel',coalesce(u.email,ws.user_id::text),'state',jsonb_build_object('accountingAccounts',coalesce(ws.state->'accountingAccounts','[]'),'accountingEntries',coalesce(ws.state->'accountingEntries','[]'))) order by ws.user_id),'[]') into workspaces
 from public.erp_state ws left join auth.users u on u.id=ws.user_id;
 return private.farmi_company_accounting_rows(workspaces,lo,hi,p_code,p_offset);
end $$;
revoke all on function public.farmi_company_accounting(text,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.farmi_company_accounting(text,text,text,integer) to authenticated;

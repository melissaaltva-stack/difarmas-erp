-- Diagnostic only; isolated CI, not a tax declaration.
create function private.farmi_fiscal_report_amounts(p_sale jsonb,p_adjustment jsonb default null)
returns jsonb language plpgsql stable set search_path='' as $amounts$
declare l jsonb; i jsonb; source_line jsonb; rate integer; net numeric; tax numeric; gross numeric; q numeric; source_q numeric;
 b0 numeric:=0; b15 numeric:=0; b18 numeric:=0; t15 numeric:=0; t18 numeric:=0; total numeric:=0; declared_total numeric; declared_tax numeric;
begin
 if jsonb_typeof(p_sale) is distinct from 'object' or coalesce(p_sale->>'type','') not in ('factura_estandar','minorista','mayorista') or nullif(btrim(p_sale->>'invoiceNumber'),'') is null or jsonb_typeof(p_sale->'items') is distinct from 'array' or jsonb_array_length(p_sale->'items')=0 then return null;end if;
 if p_adjustment is null then
  declared_total:=private.farmi_cash_report_money(p_sale->'total');declared_tax:=private.farmi_cash_report_money(p_sale->'taxTotal');
  for l in select value from jsonb_array_elements(p_sale->'items') loop
   if jsonb_typeof(l->'taxPercent') is distinct from 'number' or (l->>'taxPercent')::numeric not in (0,15,18) then return null;end if;
   rate:=(l->>'taxPercent')::integer;net:=private.farmi_cash_report_money(l->'revenue');tax:=private.farmi_cash_report_money(l->'taxAmount');gross:=private.farmi_cash_report_money(l->'lineTotal');
   if gross<>net+tax or tax<>round(net*rate/100,2) then return null;end if;
   b0:=b0+case when rate=0 then net else 0 end;b15:=b15+case when rate=15 then net else 0 end;b18:=b18+case when rate=18 then net else 0 end;t15:=t15+case when rate=15 then tax else 0 end;t18:=t18+case when rate=18 then tax else 0 end;total:=total+gross;
  end loop;
 else
  if private.farmi_fiscal_report_amounts(p_sale,null) is null or p_adjustment->>'invoiceNumber' is distinct from p_sale->>'invoiceNumber' or coalesce(p_adjustment->>'type','') not in ('Devolución parcial','Devolución total','Anulación') or jsonb_typeof(p_adjustment->'items') is distinct from 'array' or jsonb_array_length(p_adjustment->'items')=0 then return null;end if;
  declared_total:=private.farmi_cash_report_money(p_adjustment->'amount');declared_tax:=private.farmi_cash_report_money(p_adjustment->'taxAmount');
  if declared_total<=0 or declared_total<>private.farmi_cash_report_money(p_adjustment->'netAmount')+declared_tax then return null;end if;
  if exists(select 1 from jsonb_array_elements(p_adjustment->'items') x group by x->>'productId',coalesce(x->>'baseUnitsPerSale','1') having count(*)>1) then return null;end if;
  for i in select value from jsonb_array_elements(p_adjustment->'items') loop
   if (select count(*) from jsonb_array_elements(p_sale->'items') x where x->'productId'=i->'productId' and coalesce(x->'baseUnitsPerSale','1'::jsonb)=coalesce(i->'baseUnitsPerSale','1'::jsonb))<>1 then return null;end if;
   select x into source_line from jsonb_array_elements(p_sale->'items') x where x->'productId'=i->'productId' and coalesce(x->'baseUnitsPerSale','1'::jsonb)=coalesce(i->'baseUnitsPerSale','1'::jsonb);
   if jsonb_typeof(i->'quantity') is distinct from 'number' or jsonb_typeof(source_line->'qty') is distinct from 'number' then return null;end if;
   q:=(i->>'quantity')::numeric;source_q:=(source_line->>'qty')::numeric;
   if q<=0 or q<>trunc(q) or source_q<=0 or q>source_q then return null;end if;
   rate:=(source_line->>'taxPercent')::integer;net:=private.farmi_cash_report_money(i->'netAmount');tax:=private.farmi_cash_report_money(i->'taxAmount');
   if abs(net-(source_line->>'revenue')::numeric*q/source_q)>0.01 or abs(tax-(source_line->>'taxAmount')::numeric*q/source_q)>0.01 or (rate=0 and tax<>0) then return null;end if;
   b0:=b0+case when rate=0 then net else 0 end;b15:=b15+case when rate=15 then net else 0 end;b18:=b18+case when rate=18 then net else 0 end;t15:=t15+case when rate=15 then tax else 0 end;t18:=t18+case when rate=18 then tax else 0 end;total:=total+net+tax;
  end loop;
 end if;
 if total<>declared_total or t15+t18<>declared_tax then return null;end if;
 return jsonb_build_object('base0',b0,'base15',b15,'base18',b18,'tax15',t15,'tax18',t18,'total',total);
exception when invalid_parameter_value or invalid_text_representation or numeric_value_out_of_range or division_by_zero then return null;
end $amounts$;
revoke all on function private.farmi_fiscal_report_amounts(jsonb,jsonb) from public,anon,authenticated,service_role;

create function private.farmi_fiscal_report_history_valid(p_sale jsonb,p_history jsonb)
returns boolean language plpgsql stable set search_path='' as $history$
declare a jsonb; gross numeric:=0; tax numeric:=0;
begin
 if jsonb_typeof(p_history) is distinct from 'array' or private.farmi_fiscal_report_amounts(p_sale,null) is null then return false;end if;
 if exists(select 1 from jsonb_array_elements(p_history) x group by x->>'id' having count(*)>1 or x->>'id' is null) then return false;end if;
 for a in select value from jsonb_array_elements(p_history) loop
  if private.farmi_fiscal_report_amounts(p_sale,a) is null then return false;end if;
  gross:=gross+(a->>'amount')::numeric;tax:=tax+(a->>'taxAmount')::numeric;
 end loop;
 if gross>(p_sale->>'total')::numeric or tax>(p_sale->>'taxTotal')::numeric then return false;end if;
 if exists(
  with returned as (select x->'productId' pid,coalesce(x->'baseUnitsPerSale','1'::jsonb) unit,sum((x->>'quantity')::numeric) qty,sum((x->>'netAmount')::numeric) net,sum((x->>'taxAmount')::numeric) tax from jsonb_array_elements(p_history) as hist_row(adjustment_value) cross join lateral jsonb_array_elements(hist_row.adjustment_value->'items') x group by 1,2)
  select 1 from returned r join lateral (select x from jsonb_array_elements(p_sale->'items') x where x->'productId'=r.pid and coalesce(x->'baseUnitsPerSale','1'::jsonb)=r.unit) s on true
  where r.qty>(s.x->>'qty')::numeric or r.net>(s.x->>'revenue')::numeric or r.tax>(s.x->>'taxAmount')::numeric
 ) then return false;end if;
 return true;
exception when invalid_parameter_value or invalid_text_representation or numeric_value_out_of_range or division_by_zero then return false;
end $history$;
revoke all on function private.farmi_fiscal_report_history_valid(jsonb,jsonb) from public,anon,authenticated,service_role;

create function private.farmi_company_fiscal_control_rows(p_workspaces jsonb,p_from date,p_to date)
returns jsonb language plpgsql stable set search_path='' as $company$
declare ev record; a jsonb; sign_value integer; count_sales bigint:=0; count_adjustments bigint:=0; invalid_dates bigint:=0; unreconciled bigint:=0; invalid_workspaces bigint:=0; b0 numeric:=0;b15 numeric:=0;b18 numeric:=0;t15 numeric:=0;t18 numeric:=0;total numeric:=0;
begin
 if jsonb_typeof(p_workspaces) is distinct from 'array' or p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_from>p_to then raise exception 'Invalid fiscal report inputs' using errcode='22023';end if;
 select count(*) into invalid_workspaces from jsonb_array_elements(p_workspaces) w where nullif(w->>'ownerId','') is null or jsonb_typeof(w->'state') is distinct from 'object' or jsonb_typeof(coalesce(w->'state'->'sales','[]')) is distinct from 'array' or jsonb_typeof(coalesce(w->'state'->'saleAdjustments','[]')) is distinct from 'array';
 if invalid_workspaces>0 or exists(select 1 from jsonb_array_elements(p_workspaces) w group by w->>'ownerId' having count(*)>1) then
  return jsonb_build_object('scope','company-fiscal-control','from',p_from,'to',p_to,'workspaces',jsonb_array_length(p_workspaces),'invalidWorkspaces',greatest(invalid_workspaces,1),'sales',0,'adjustments',0,'invalidDates',0,'unreconciled',0,'complete',false,'totals',null);
 end if;
 for ev in
 with s0 as (select w->>'ownerId' owner_id,x sale,x->>'id' sale_id,lower(btrim(x->>'invoiceNumber')) invoice,private.farmi_audit_day(x->>'date') event_day from jsonb_array_elements(p_workspaces) w cross join lateral jsonb_array_elements(coalesce(w->'state'->'sales','[]')) x),
 s1 as (select *,count(*) over(partition by owner_id,sale_id) id_count,count(*) over(partition by invoice) invoice_count from s0),
 a0 as (select w->>'ownerId' owner_id,x adjustment,x->>'saleId' sale_id,x->>'id' adjustment_id,private.farmi_audit_day(x->>'date') event_day from jsonb_array_elements(p_workspaces) w cross join lateral jsonb_array_elements(coalesce(w->'state'->'saleAdjustments','[]')) x),
 a1 as (select *,count(*) over(partition by owner_id,adjustment_id) id_count from a0),
 hist as (select owner_id,sale_id,jsonb_agg(adjustment) adjustments from a1 group by owner_id,sale_id)
 select s.event_day,'sale'::text kind,s.sale,null::jsonb adjustment,null::jsonb history,(s.id_count=1 and s.invoice_count=1 and nullif(s.sale_id,'') is not null and nullif(s.invoice,'') is not null) valid from s1 s
 union all
 select x.event_day,'adjustment',s.sale,x.adjustment,h.adjustments,(x.id_count=1 and nullif(x.adjustment_id,'') is not null and s.id_count=1 and s.invoice_count=1 and nullif(s.invoice,'') is not null) from a1 x left join s1 s on s.owner_id=x.owner_id and s.sale_id=x.sale_id and s.id_count=1 left join hist h on h.owner_id=x.owner_id and h.sale_id=x.sale_id
 loop
  if ev.event_day is null then invalid_dates:=invalid_dates+1;continue;end if;
  if ev.event_day not between p_from and p_to then continue;end if;
  if ev.kind='sale' then count_sales:=count_sales+1;sign_value:=1;else count_adjustments:=count_adjustments+1;sign_value:=-1;end if;
  a:=null;
  if ev.valid is true then
   if ev.kind='sale' then a:=private.farmi_fiscal_report_amounts(ev.sale,null);
   elsif private.farmi_fiscal_report_history_valid(ev.sale,ev.history) then a:=private.farmi_fiscal_report_amounts(ev.sale,ev.adjustment);end if;
  end if;
  if a is null then unreconciled:=unreconciled+1;continue;end if;
  b0:=b0+sign_value*(a->>'base0')::numeric;b15:=b15+sign_value*(a->>'base15')::numeric;b18:=b18+sign_value*(a->>'base18')::numeric;t15:=t15+sign_value*(a->>'tax15')::numeric;t18:=t18+sign_value*(a->>'tax18')::numeric;total:=total+sign_value*(a->>'total')::numeric;
 end loop;
 return jsonb_build_object('scope','company-fiscal-control','from',p_from,'to',p_to,'workspaces',jsonb_array_length(p_workspaces),'invalidWorkspaces',0,'sales',count_sales,'adjustments',count_adjustments,'invalidDates',invalid_dates,'unreconciled',unreconciled,'complete',invalid_dates=0 and unreconciled=0,'totals',jsonb_build_object('base0',b0,'base15',b15,'base18',b18,'tax15',t15,'tax18',t18,'total',total));
end $company$;
revoke all on function private.farmi_company_fiscal_control_rows(jsonb,date,date) from public,anon,authenticated,service_role;

create function public.farmi_company_fiscal_control(p_from text,p_to text)
returns jsonb language plpgsql stable security definer set search_path='' as $report$
declare lo date;hi date;workspaces jsonb;
begin
 perform private.farmi_require_fiscal_admin();
 if coalesce(p_from,'')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(p_to,'')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Invalid report dates' using errcode='22023';end if;
 lo:=private.farmi_audit_day(p_from);hi:=private.farmi_audit_day(p_to);
 if lo is null or hi is null or lo>hi or hi>(now() at time zone 'America/Tegucigalpa')::date or hi-lo>366 then raise exception 'Invalid report period' using errcode='22023';end if;
 select coalesce(jsonb_agg(jsonb_build_object('ownerId',e.user_id,'state',jsonb_build_object('sales',coalesce(e.state->'sales','[]'),'saleAdjustments',coalesce(e.state->'saleAdjustments','[]'))) order by e.user_id),'[]') into workspaces from public.erp_state e;
 return private.farmi_company_fiscal_control_rows(workspaces,lo,hi);
end $report$;
revoke all on function public.farmi_company_fiscal_control(text,text) from public,anon,authenticated,service_role;
grant execute on function public.farmi_company_fiscal_control(text,text) to authenticated;

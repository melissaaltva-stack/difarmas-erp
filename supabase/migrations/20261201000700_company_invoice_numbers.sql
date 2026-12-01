-- Pilot: one sequence per document prefix across all ERP accounts.
-- The candidate is advisory until the same locked transaction commits the sale.
create or replace function private.farmi_invoice_candidate(p_kind text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare meta jsonb; cfg jsonb; fiscal jsonb; prefix text; digits int; floor_number bigint; last_number bigint; next_number bigint; max_number bigint; lo text; hi text; stored text;
begin
 meta:=private.farmi_current_erp_access();
 if p_kind not in ('standard','pos') or p_kind is null then raise exception 'Invalid invoice kind' using errcode='22023';end if;
 if not private.farmi_has_module(meta,case when p_kind='standard' then array['facturacion_estandar'] else array['ventas','facturacion_estandar'] end) then
  raise exception 'Invoice permission required' using errcode='42501';
 end if;
 select state->'settings' into cfg from public.erp_state where user_id=auth.uid();
 fiscal:=cfg->'billingInfo';
 if p_kind='standard' then
  -- Keep the existing standard commercial-document series. This is not a SAR authorization.
  prefix:='001-001-';digits:=10;floor_number:=100002037;max_number:=9999999999;
 else
  digits:=8;floor_number:=1;max_number:=99999999;
  stored:=cfg->'documentNumbering'->'factura'->>'nextNumber';
  if stored is not null then
   if stored!~'^[0-9]{1,8}$' or stored::bigint<1 then raise exception 'Invalid POS sequence' using errcode='22023';end if;
   floor_number:=greatest(floor_number,stored::bigint);
  end if;
  if nullif(btrim(fiscal->>'cai'),'') is not null then
   prefix:=btrim(fiscal->>'invoiceSeries');
   lo:=regexp_replace(coalesce(fiscal->>'authorizedRangeStart',''),'[^0-9]','','g');
   hi:=regexp_replace(coalesce(fiscal->>'authorizedRangeEnd',''),'[^0-9]','','g');
   if prefix is null or prefix!~'^[0-9]{3}-[0-9]{3}-[0-9]{2}$' or lo!~'^[0-9]{8}$' or hi!~'^[0-9]{8}$' or lo::bigint>hi::bigint then
    raise exception 'Invalid fiscal series or range' using errcode='22023';
   end if;
   floor_number:=greatest(floor_number,lo::bigint);max_number:=hi::bigint;
  else
   prefix:=coalesce(nullif(btrim(cfg->'documentNumbering'->'factura'->>'prefix'),''),'FAC-');
   if length(prefix)>32 or prefix!~'^[A-Za-z0-9-]+$' then raise exception 'Invalid invoice prefix' using errcode='22023';end if;
  end if;
 end if;
 select max(right(invoice_number,digits)::bigint) into last_number
 from private.farmi_invoice_registry
 where length(invoice_number)=length(prefix)+digits
 and left(invoice_number,length(prefix))=lower(prefix)
 and right(invoice_number,digits)~'^[0-9]+$';
 next_number:=greatest(floor_number,coalesce(last_number+1,floor_number));
 if next_number>max_number then raise exception 'Invoice range exhausted' using errcode='22023';end if;
 return jsonb_build_object('number',prefix||lpad(next_number::text,digits,'0'),'sequence',next_number,'kind',p_kind);
end $$;
revoke all on function private.farmi_invoice_candidate(text) from public,anon,authenticated;
create or replace function public.farmi_next_invoice_number(p_kind text)
returns jsonb language sql security definer set search_path='' as $$
 select private.farmi_invoice_candidate(p_kind)
$$;
revoke all on function public.farmi_next_invoice_number(text) from public,anon,authenticated;
grant execute on function public.farmi_next_invoice_number(text) to authenticated;

-- Move the existing commit implementation out of the exposed schema.
alter function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) set schema private;
alter function private.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) rename to farmi_shared_inventory_commit_core;
revoke all on function private.farmi_shared_inventory_commit_core(uuid,timestamptz,jsonb) from public,anon,authenticated;
create function public.farmi_shared_inventory_commit(p_inventory_revision uuid,p_personal_revision timestamptz,p_patch jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare meta jsonb; current_rev uuid; old_sales jsonb; own_rev timestamptz; new_sale jsonb; old_sale jsonb; candidate jsonb; kind text; additions int;
begin
 meta:=private.farmi_current_erp_access();
 -- The shared lock serializes candidate verification and invoice registry insertion.
 select revision into current_rev from private.farmi_shared_inventory where singleton for update;
 if not found or current_rev is distinct from p_inventory_revision then raise exception 'Inventory revision conflict' using errcode='40001';end if;
 select updated_at,coalesce(state->'sales','[]'::jsonb) into own_rev,old_sales from public.erp_state where user_id=auth.uid() for update;
 if own_rev is distinct from p_personal_revision then raise exception 'Personal revision conflict' using errcode='40001';end if;
 old_sales:=coalesce(old_sales,'[]'::jsonb);
 if p_patch?'sales' then
  if jsonb_typeof(p_patch->'sales')<>'array' then raise exception 'Invalid sales' using errcode='22023';end if;
  for old_sale in select value from jsonb_array_elements(old_sales) loop
   if not exists(select 1 from jsonb_array_elements(p_patch->'sales') n where n->'id'=old_sale->'id' and n->'invoiceNumber' is not distinct from old_sale->'invoiceNumber') then
    raise exception 'Issued sales cannot be removed or renumbered' using errcode='42501';
   end if;
  end loop;
  select count(*) into additions from jsonb_array_elements(p_patch->'sales') n where not exists(select 1 from jsonb_array_elements(old_sales) o where o->'id'=n->'id');
  if additions>1 then raise exception 'Only one new sale per invoice transaction' using errcode='22023';end if;
  if additions=1 then
   select n into new_sale from jsonb_array_elements(p_patch->'sales') n where not exists(select 1 from jsonb_array_elements(old_sales) o where o->'id'=n->'id');
   kind:=case new_sale->>'type' when 'factura_estandar' then 'standard' when 'minorista' then 'pos' when 'mayorista' then 'pos' else null end;
   candidate:=private.farmi_invoice_candidate(kind);
   if lower(btrim(new_sale->>'invoiceNumber')) is distinct from lower(candidate->>'number') then
    raise exception 'Invoice number changed; refresh and confirm again' using errcode='40001';
   end if;
   if kind='pos' and (p_patch->'settings'->'documentNumbering'->'factura'->>'nextNumber') is distinct from ((candidate->>'sequence')::bigint+1)::text then
    raise exception 'POS sequence must advance with the sale' using errcode='22023';
   end if;
  end if;
 end if;
 return private.farmi_shared_inventory_commit_core(p_inventory_revision,p_personal_revision,p_patch);
end $$;
revoke all on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) to authenticated;

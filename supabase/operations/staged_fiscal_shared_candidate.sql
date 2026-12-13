-- STAGED: isolated CI only. No official fiscal number or change to historical rows.
-- Both modules use the same existing central registry when a CAI is configured.
create or replace function private.farmi_invoice_candidate(p_kind text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare meta jsonb; cfg jsonb; fiscal jsonb; prefix text; digits int; floor_number bigint; last_number bigint; next_number bigint; max_number bigint; lo text; hi text; stored text;
begin
 meta:=private.farmi_current_erp_access();
 if p_kind not in ('standard','pos') or p_kind is null then raise exception 'Invalid invoice kind' using errcode='22023';end if;
 if not private.farmi_has_module(meta,case when p_kind='standard' then array['facturacion_estandar'] else array['ventas'] end) then
  raise exception 'Invoice permission required' using errcode='42501';
 end if;
 select state->'settings' into cfg from public.erp_state where user_id=auth.uid();
 fiscal:=cfg->'billingInfo';
 if p_kind='standard' and nullif(btrim(fiscal->>'cai'),'') is null then
  -- Keep the existing standard commercial-document series. This is not a SAR authorization.
  prefix:='001-001-';digits:=10;floor_number:=100002037;max_number:=9999999999;
 else
  digits:=8;floor_number:=1;max_number:=99999999;
  stored:=cfg->'documentNumbering'->'factura'->>'nextNumber';
  if stored is not null then
   if stored!~'^[0-9]{1,8}$' or stored::bigint<1 then raise exception 'Invalid POS sequence' using errcode='22023';end if;
   if nullif(btrim(fiscal->>'cai'),'') is null then floor_number:=greatest(floor_number,stored::bigint);end if;
  end if;
  if nullif(btrim(fiscal->>'cai'),'') is not null then
   perform private.farmi_validate_fiscal_config(cfg,(clock_timestamp() at time zone 'America/Tegucigalpa')::date);
   prefix:=btrim(fiscal->>'invoiceSeries');
   lo:=regexp_replace(coalesce(fiscal->>'authorizedRangeStart',''),'[^0-9]','','g');
   hi:=regexp_replace(coalesce(fiscal->>'authorizedRangeEnd',''),'[^0-9]','','g');
   if prefix is null or prefix!~'^[0-9]{3}-[0-9]{3}-01 or lo!~'^[0-9]{8}$' or hi!~'^[0-9]{8}$' or lo::bigint<1 or lo::bigint>hi::bigint then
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
 if nullif(btrim(fiscal->>'cai'),'') is not null and stored is not null and stored::bigint>next_number then raise exception 'Local counter ahead of central registry; fiscal reconciliation required' using errcode='22023';end if;
 if next_number>max_number then raise exception 'Invoice range exhausted' using errcode='22023';end if;
 return jsonb_build_object('number',prefix||lpad(next_number::text,digits,'0'),'sequence',next_number,'kind',p_kind);
end $$;
revoke all on function private.farmi_invoice_candidate(text) from public,anon,authenticated,service_role;
 or lo!~'^[0-9]{8}$' or hi!~'^[0-9]{8}$' or lo::bigint<1 or lo::bigint>hi::bigint then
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

create or replace function public.farmi_shared_inventory_commit(p_inventory_revision uuid,p_personal_revision timestamptz,p_patch jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rev uuid; own public.erp_state%rowtype; sale jsonb; result jsonb;
begin
 perform private.farmi_current_erp_access();
 if p_patch?'sales' then
  select revision into rev from private.farmi_shared_inventory where singleton for update;
  if not found or rev is distinct from p_inventory_revision then raise exception 'Inventory revision conflict' using errcode='40001';end if;
  select * into own from public.erp_state where user_id=auth.uid() for update;
  if not found or own.updated_at is distinct from p_personal_revision then raise exception 'Personal revision conflict' using errcode='40001';end if;
  if jsonb_typeof(p_patch->'sales')='array' then
   if exists(select 1 from jsonb_array_elements(p_patch->'sales') n join jsonb_array_elements(coalesce(own.state->'sales','[]')) o on n->'id'=o->'id'
    join private.farmi_internal_fiscal_snapshots f on f.invoice_number=lower(btrim(o->>'invoiceNumber'))
    where n is distinct from o) then raise exception 'Linked fiscal document is immutable; use authorized adjustment' using errcode='42501';end if;
   select n into sale from jsonb_array_elements(p_patch->'sales') n where n->>'type' in ('minorista','mayorista','factura_estandar')
   and not exists(select 1 from jsonb_array_elements(coalesce(own.state->'sales','[]')) o where o->'id'=n->'id');
  end if;
 end if;
 result:=private.farmi_pre_fiscal_shared_commit(p_inventory_revision,p_personal_revision,p_patch);
 if sale is not null then
  perform private.farmi_attach_internal_fiscal(case when sale->>'type'='factura_estandar' then 'standard' else 'pos' end,sale->>'id',sale->>'invoiceNumber',own.state->'settings');
 end if;
 return result;
end $$;
revoke all on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) to authenticated;


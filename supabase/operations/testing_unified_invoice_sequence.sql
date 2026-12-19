-- Farmi Testing only. Keep module permissions, registry, revision lock and historical data.
-- Stop if staged SAR issuance or a different numbering implementation is installed.
do $guard$
begin
 if to_regprocedure('private.farmi_pre_fiscal_invoice_candidate(text)') is not null
    or position('floor_number:=100002037' in pg_get_functiondef('private.farmi_invoice_candidate(text)'::regprocedure))=0
 then raise exception 'Unexpected numbering baseline'; end if;
end $guard$;

CREATE OR REPLACE FUNCTION private.farmi_invoice_candidate(p_kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare meta jsonb; cfg jsonb; fiscal jsonb; prefix text; digits int; floor_number bigint; last_number bigint; next_number bigint; max_number bigint; lo text; hi text; stored text;
begin
 meta:=private.farmi_current_erp_access();
 if p_kind not in ('standard','pos') or p_kind is null then raise exception 'Invalid invoice kind' using errcode='22023';end if;
 if not private.farmi_has_module(meta,case when p_kind='standard' then array['facturacion_estandar'] else array['ventas'] end) then
  raise exception 'Invoice permission required' using errcode='42501';
 end if;
 select state->'settings' into cfg from public.erp_state where user_id=auth.uid();
 fiscal:=cfg->'billingInfo';
 -- The module selects permissions only. The series comes from company settings.
 digits:=8;floor_number:=1;max_number:=99999999;
 stored:=cfg->'documentNumbering'->'factura'->>'nextNumber';
 if stored is not null then
  if stored!~'^[0-9]{1,8}$' or stored::bigint<1 then raise exception 'Invalid invoice sequence' using errcode='22023';end if;
  floor_number:=greatest(floor_number,stored::bigint);
 end if;
 if nullif(btrim(fiscal->>'cai'),'') is not null then
  perform private.farmi_validate_fiscal_config(cfg,(clock_timestamp() at time zone 'America/Tegucigalpa')::date);
  prefix:=btrim(fiscal->>'invoiceSeries');
  lo:=regexp_replace(coalesce(fiscal->>'authorizedRangeStart',''),'[^0-9]','','g');
  hi:=regexp_replace(coalesce(fiscal->>'authorizedRangeEnd',''),'[^0-9]','','g');
  if prefix is null or prefix!~'^[0-9]{3}-[0-9]{3}-[0-9]{2}$' or lo!~'^[0-9]{8}$' or hi!~'^[0-9]{8}$' or lo::bigint<1 or lo::bigint>hi::bigint then
   raise exception 'Invalid fiscal series or range' using errcode='22023';
  end if;
  floor_number:=greatest(floor_number,lo::bigint);max_number:=hi::bigint;
 else
  prefix:=coalesce(nullif(btrim(cfg->'documentNumbering'->'factura'->>'prefix'),''),'FAC-');
  if length(prefix)>32 or prefix!~'^[A-Za-z0-9-]+$' then raise exception 'Invalid invoice prefix' using errcode='22023';end if;
 end if;
 select max(right(invoice_number,digits)::bigint) into last_number
 from private.farmi_invoice_registry
 where length(invoice_number)=length(prefix)+digits
 and left(invoice_number,length(prefix))=lower(prefix)
 and right(invoice_number,digits)~'^[0-9]+$';
 next_number:=greatest(floor_number,coalesce(last_number+1,floor_number));
 if next_number>max_number then raise exception 'Invoice range exhausted' using errcode='22023';end if;
 return jsonb_build_object('number',prefix||lpad(next_number::text,digits,'0'),'sequence',next_number,'kind',p_kind);
end $function$;
revoke all on function private.farmi_invoice_candidate(text) from public, anon, authenticated, service_role;

-- Preserve the installed commit checks, including consolidated orders and inventory.
do $guard$
declare
 original text:=pg_get_functiondef('public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb)'::regprocedure);
 needle text:=$old$if kind='pos' and (p_patch->'settings'->'documentNumbering'->'factura'->>'nextNumber')$old$;
 replacement text:=$new$if (p_patch->'settings'->'documentNumbering'->'factura'->>'nextNumber')$new$;
begin
 if cardinality(string_to_array(original,needle))<>2
    or position('candidate:=private.farmi_invoice_candidate(kind)' in original)=0
 then raise exception 'Unexpected invoice commit baseline'; end if;
 execute replace(replace(original,needle,replacement),'POS sequence must advance with the sale','Invoice sequence must advance with the sale');
end $guard$;

-- Internal numbering controls only. Never assert fiscal approval or rewrite issued documents.
create or replace function private.farmi_validate_fiscal_config(cfg jsonb,p_day date)
returns void language plpgsql stable set search_path='' as $$
declare fiscal jsonb:=cfg->'billingInfo'; expiry date;
begin
 if nullif(btrim(fiscal->>'cai'),'') is null then return;end if;
 if btrim(fiscal->>'cai') !~* '^[A-Z0-9]{6}(-[A-Z0-9]{6}){4}-[A-Z0-9]{2}$' then raise exception 'Invalid CAI format' using errcode='22023';end if;
 if coalesce(btrim(cfg->>'rtn'),'') !~ '^[0-9]{14}$' then raise exception 'Invalid issuer RTN format' using errcode='22023';end if;
 if coalesce(fiscal->>'authorizationExpiry','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Fiscal emission deadline required' using errcode='22023';end if;
 expiry:=private.farmi_audit_day(fiscal->>'authorizationExpiry');
 if expiry is null or p_day is null or not isfinite(p_day) or expiry<p_day then raise exception 'Fiscal authorization expired or invalid' using errcode='22023';end if;
end $$;
revoke all on function private.farmi_validate_fiscal_config(jsonb,date) from public,anon,authenticated,service_role;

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

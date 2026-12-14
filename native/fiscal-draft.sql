-- Draft validation only. Never save a CAI, reserve a number or certify SAR authorization.
create function private.farmi_native_fiscal_draft(p_fields jsonb,p_day date)
returns jsonb language plpgsql immutable set search_path='' as $$
declare k text; v text; expiry date; lo bigint; hi bigint; n bigint;
begin
 if jsonb_typeof(p_fields) is distinct from 'object' or octet_length(p_fields::text)>2048 or p_day is null or not isfinite(p_day) then return '{"invalid":true}';end if;
 if exists(select 1 from jsonb_object_keys(p_fields) as fields(field_name) where fields.field_name not in ('rtn','cai','series','rangeStart','rangeEnd','nextNumber','expiry')) then return '{"invalid":true}';end if;
 foreach k in array array['rtn','cai','series','rangeStart','rangeEnd','nextNumber','expiry'] loop
  if jsonb_typeof(p_fields->k) is distinct from 'string' or char_length(p_fields->>k)>64 then return jsonb_build_object('invalid',true,'field',k);end if;
 end loop;
 if p_fields->>'rtn' !~ '^[0-9]{14}$' then return '{"invalid":true,"field":"rtn"}';end if;
 if p_fields->>'cai' !~* '^[A-Z0-9]{6}(-[A-Z0-9]{6}){4}-[A-Z0-9]{2}$' then return '{"invalid":true,"field":"cai"}';end if;
 if p_fields->>'series' !~ '^[0-9]{3}-[0-9]{3}-[0-9]{2}$' then return '{"invalid":true,"field":"series"}';end if;
 foreach k in array array['rangeStart','rangeEnd','nextNumber'] loop
  if p_fields->>k !~ '^[0-9]{8}$' then return jsonb_build_object('invalid',true,'field',k);end if;
 end loop;
 lo:=(p_fields->>'rangeStart')::bigint;hi:=(p_fields->>'rangeEnd')::bigint;n:=(p_fields->>'nextNumber')::bigint;
 if lo<1 or hi<lo then return '{"invalid":true,"field":"rangeEnd"}';end if;
 if n<lo or n>hi then return '{"invalid":true,"field":"nextNumber"}';end if;
 v:=p_fields->>'expiry';
 if v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return '{"invalid":true,"field":"expiry"}';end if;
 begin expiry:=v::date;exception when datetime_field_overflow or invalid_datetime_format then return '{"invalid":true,"field":"expiry"}';end;
 if expiry<p_day then return '{"expired":true}';end if;
 return jsonb_build_object('mode','draft-only','series',p_fields->>'series','rangeStart',lo,'rangeEnd',hi,'nextNumber',n,'expiry',expiry,'daysRemaining',expiry-p_day,'authorized',false);
end $$;
revoke all on function private.farmi_native_fiscal_draft(jsonb,date) from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create function farmi_native_auth.fiscal_draft_check(p_digest text,p_fields jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; r jsonb; prefix text; last_number bigint; proposed bigint; hi bigint; today date:=(clock_timestamp() at time zone 'America/Tegucigalpa')::date;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 r:=private.farmi_native_fiscal_draft(p_fields,today);
 if r->>'mode' is distinct from 'draft-only' then return r;end if;
 prefix:=r->>'series';hi:=(r->>'rangeEnd')::bigint;proposed:=(r->>'nextNumber')::bigint;
 -- Compare both the historical no-separator representation and the explicit separated one.
 select max(right(invoice_number,8)::bigint) into last_number from private.farmi_invoice_registry
 where left(invoice_number,length(prefix))=lower(prefix)
 and right(invoice_number,8)~'^[0-9]{8}$'
 and (length(invoice_number)=length(prefix)+8 or (length(invoice_number)=length(prefix)+9 and substring(invoice_number,length(prefix)+1,1)='-'));
 if last_number is not null and last_number>=hi then return '{"exhausted":true}';end if;
 if last_number is not null and proposed<=last_number then return jsonb_build_object('sequenceConflict',true,'minimumNext',lpad((last_number+1)::text,8,'0'));end if;
 return r||jsonb_build_object('nextPreview',prefix||'-'||lpad(proposed::text,8,'0'),'remaining',hi-proposed+1,'asOf',today,'registryChecked',true,'issuanceEnabled',false);
end $$;
revoke all on function farmi_native_auth.fiscal_draft_check(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.fiscal_draft_check(text,jsonb) to farmi_native_auth_gateway;

-- POS planning only: no invoice number, payment, stock or ledger write.
create function private.farmi_native_pos_line(p_product jsonb,p_lots jsonb,p_qty numeric,p_mode text,p_today date)
returns jsonb language plpgsql immutable set search_path='' as $$
declare price numeric; rate numeric; stock numeric; available numeric:=0; remaining numeric:=p_qty; l jsonb; take numeric; allocations jsonb:='[]'; subtotal numeric; tax numeric; balance numeric;
begin
 if p_product is null or nullif(btrim(p_product->>'archivedAt'),'') is not null or coalesce(p_product->>'itemType','Producto')<>'Producto' or p_product?'fractionParentId' or coalesce(p_product->'unitInventoryEnabled','false')='true' or coalesce(p_product->'priceIncludesTax','false')='true' then return '{"notEligible":true}';end if;
 if p_qty is null or p_qty not between 1 and 1000000 or p_qty<>trunc(p_qty) or p_mode is null or p_mode not in ('retail','wholesale') then return '{"invalid":true}';end if;
 price:=(p_product->>p_mode)::numeric;
 rate:=case when p_product->'taxEnabled'='true'::jsonb then (p_product->>'taxRate')::numeric else 0 end;
 stock:=(p_product->>'stock')::numeric;
 if price is null or price not between 0.01 and 100000000 or price<>round(price,2) or rate is null or rate not in (0,15,18) or stock is null or stock<0 or stock<>trunc(stock) then return '{"notEligible":true}';end if;
 if (select coalesce(sum((x->>'quantityRemaining')::numeric),0) from jsonb_array_elements(p_lots) x where x->'productId'=p_product->'id') is distinct from stock then return '{"notEligible":true}';end if;
 for l in select x from jsonb_array_elements(p_lots) x where x->'productId'=p_product->'id' and (x->>'quantityRemaining')::numeric>0 and (x->>'expiry')::date>=p_today and coalesce(x->>'status','') not in ('Bloqueado','Vencido','Agotado') order by (x->>'expiry')::date,(x->>'receivedAt')::timestamptz,x->>'id' loop
  balance:=(l->>'quantityRemaining')::numeric;available:=available+balance;
  if remaining>0 then
   take:=least(remaining,balance);remaining:=remaining-take;
   allocations:=allocations||jsonb_build_array(jsonb_build_object('lotId',l->>'id','lotCode',l->>'lotCode','expiry',l->>'expiry','quantity',take));
  end if;
 end loop;
 if remaining>0 or stock<p_qty then return jsonb_build_object('insufficient',true,'available',available);end if;
 subtotal:=price*p_qty;tax:=round(subtotal*rate/100,2);
 return jsonb_build_object('productId',p_product->'id','code',p_product->>'code','name',p_product->>'name','quantity',p_qty,'priceMode',p_mode,'unitPrice',price,'taxRate',rate,'subtotal',subtotal,'tax',tax,'total',subtotal+tax,'available',available,'allocations',allocations);
end $$;
revoke all on function private.farmi_native_pos_line(jsonb,jsonb,numeric,text,date) from public,anon,authenticated,service_role,farmi_native_auth_gateway;
create function farmi_native_auth.pos_preview(p_digest text,p_revision uuid,p_items jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u jsonb; inv jsonb; rev uuid; e jsonb; p jsonb; line jsonb; lines jsonb:='[]'; subtotal numeric:=0; tax numeric:=0; today date:=(clock_timestamp() at time zone 'UTC')::date;
begin
 u:=farmi_native_auth.session_user(p_digest);
 if u is null then return null;end if;
 if u#>>'{app_metadata,farmi_role}' is distinct from 'Administrador' then return '{"denied":true}';end if;
 if jsonb_typeof(p_items) is distinct from 'array' or octet_length(p_items::text)>9000 then return '{"invalid":true}';end if;
 if jsonb_array_length(p_items) not between 1 and 30 then return '{"invalid":true}';end if;
 for e in select value from jsonb_array_elements(p_items) loop
  if jsonb_typeof(e) is distinct from 'object' then return '{"invalid":true}';end if;
  if exists(select 1 from jsonb_object_keys(e) k where k not in ('productId','quantity','priceMode')) or jsonb_typeof(e->'productId') is distinct from 'number' or jsonb_typeof(e->'quantity') is distinct from 'number' or jsonb_typeof(e->'priceMode') is distinct from 'string' then return '{"invalid":true}';end if;
  if (e->>'productId')::numeric not between 1 and 9007199254740991 or (e->>'productId')::numeric<>trunc((e->>'productId')::numeric) or (e->>'quantity')::numeric not between 1 and 1000000 or (e->>'quantity')::numeric<>trunc((e->>'quantity')::numeric) or e->>'priceMode' not in ('retail','wholesale') then return '{"invalid":true}';end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(p_items) x group by x->'productId' having count(*)>1) then return '{"duplicateProduct":true}';end if;
 select state,revision into inv,rev from private.farmi_shared_inventory where singleton;
 if not found then raise exception 'Inventory unavailable';end if;
 if p_revision is not null and rev is distinct from p_revision then return '{"conflict":true}';end if;
 for e in select value from jsonb_array_elements(p_items) loop
  select x into p from jsonb_array_elements(coalesce(inv->'products','[]')) x where x->'id'=e->'productId';
  if p is null then return '{"missing":true}';end if;
  if not coalesce(inv->'fefoProductIds','[]') @> jsonb_build_array(e->'productId') then return jsonb_build_object('notEligible',true,'productId',e->'productId');end if;
  line:=private.farmi_native_pos_line(p,coalesce(inv->'inventoryLots','[]'),(e->>'quantity')::numeric,e->>'priceMode',today);
  if line?'notEligible' or line?'invalid' or line?'insufficient' then return line||jsonb_build_object('productId',e->'productId');end if;
  subtotal:=subtotal+(line->>'subtotal')::numeric;tax:=tax+(line->>'tax')::numeric;
  lines:=lines||jsonb_build_array(line);
 end loop;
 if subtotal+tax>1000000000000 then return '{"invalid":true}';end if;
 return jsonb_build_object('revision',rev,'asOf',today,'mode','preview-only','lines',lines,'subtotal',subtotal,'tax',tax,'total',subtotal+tax);
end $$;
revoke all on function farmi_native_auth.pos_preview(text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function farmi_native_auth.pos_preview(text,uuid,jsonb) to farmi_native_auth_gateway;

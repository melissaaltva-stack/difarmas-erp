-- Testing-only customer price level validator. Apply only after testing_pos_isv.sql; no historical write.
create or replace function private.farmi_validate_sale_pricing(p_products jsonb,p_sale jsonb)
returns void language plpgsql stable set search_path='' as $$
declare l jsonb;p jsonb;opt jsonb;q numeric;mult numeric;expected_price numeric;expected_cost numeric;base_price numeric;unit_price numeric;unit_cost numeric;disc numeric;rate numeric;net numeric;discount numeric;tax numeric;gross numeric;line_cost numeric;profit numeric;sum_gross numeric:=0;sum_cost numeric:=0;sum_profit numeric:=0;sum_tax numeric:=0;sum_discount numeric:=0;wholesale boolean;standard boolean;pos_v1 boolean;price_field text;expected_discount numeric;expected_net numeric;expected_tax numeric;level text;level_key text;additional boolean;price_count integer;
begin
 standard:=p_sale->>'type'='factura_estandar';
 pos_v1:=not standard and coalesce(p_sale->'posPricingVersion'='1'::jsonb,false);
 if p_sale?'posPricingVersion' and not pos_v1 then raise exception 'Invalid POS pricing version' using errcode='22023';end if;
 if p_sale->>'type' is null or p_sale->>'type' not in ('factura_estandar','minorista','mayorista') then raise exception 'Invalid sale price list' using errcode='22023';end if;
 level:=coalesce(p_sale->>'priceList',case when standard then '' when p_sale->>'type'='mayorista' then 'Precio de venta mayoreo' else 'Precio de venta 1' end);
 if level='' or char_length(level)>160 then raise exception 'Invalid sale price level' using errcode='22023';end if;
 additional:=level not in ('Precio de venta 1','Precio de venta mayoreo');
 if not standard and ((additional and (not pos_v1 or p_sale->>'type'<>'minorista')) or (not additional and (level='Precio de venta mayoreo')<>(p_sale->>'type'='mayorista'))) then raise exception 'Inconsistent POS price list' using errcode='22023';end if;
 level_key:=lower(btrim(regexp_replace(normalize(level,NFC),'[[:space:]]+',' ','g')));
 if additional and level_key in ('','precio de venta 1','precio de venta mayoreo') then raise exception 'Reserved price level' using errcode='22023';end if;
 wholesale:=p_sale->>'type'='mayorista' or (standard and p_sale->>'priceList'='Precio de venta mayoreo');
 price_field:=case when wholesale then 'wholesale' else 'retail' end;
 if jsonb_typeof(p_sale->'items') is distinct from 'array' or jsonb_array_length(p_sale->'items')=0 then raise exception 'Sale pricing lines required' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_sale->'items') x group by x->'productId' having count(*)>1) then raise exception 'Duplicate product pricing lines' using errcode='22023';end if;
 for l in select value from jsonb_array_elements(p_sale->'items') loop
  select x into p from jsonb_array_elements(p_products) x where x->'id'=l->'productId';
  if not found then raise exception 'Sale product unavailable' using errcode='22023';end if;
  q:=private.farmi_pricing_number(l->'qty');mult:=private.farmi_pricing_number(coalesce(l->'baseUnitsPerSale','1'));
  if q<1 or q<>trunc(q) or mult<1 or mult<>trunc(mult) or mult>1000000 then raise exception 'Invalid sale multiplier' using errcode='22023';end if;
  expected_price:=private.farmi_pricing_number(p->price_field);
  expected_cost:=private.farmi_pricing_number(p->'cost')*mult;
  if mult>1 then
   if p->'unitInventoryEnabled' is distinct from 'true'::jsonb then raise exception 'Presentation not enabled' using errcode='22023';end if;
   if (select count(*) from jsonb_array_elements(coalesce(p->'unitPresentations','[]')) x where x->'unitsPerPresentation'=to_jsonb(mult) and x->>'name'=l->>'unit')<>1 then raise exception 'Unknown or ambiguous sale presentation' using errcode='22023';end if;
   select x into opt from jsonb_array_elements(p->'unitPresentations') x where x->'unitsPerPresentation'=to_jsonb(mult) and x->>'name'=l->>'unit';
   expected_price:=private.farmi_pricing_number(opt->(case when wholesale then 'wholesalePrice' else 'retailPrice' end));
  end if;
  if additional then
   select count(*) into price_count from jsonb_array_elements(coalesce(p->'additionalPrices','[]')) x
    where lower(btrim(regexp_replace(normalize(coalesce(x->>'name',''),NFC),'[[:space:]]+',' ','g')))=level_key;
   if price_count<>1 then raise exception 'Unknown or ambiguous additional price level' using errcode='22023';end if;
   select x into opt from jsonb_array_elements(coalesce(p->'additionalPrices','[]')) x
    where lower(btrim(regexp_replace(normalize(coalesce(x->>'name',''),NFC),'[[:space:]]+',' ','g')))=level_key;
   if coalesce(opt->'units','1'::jsonb)<>'1'::jsonb then raise exception 'Invalid additional price units' using errcode='22023';end if;
   if opt?'taxRate' and private.farmi_pricing_number(opt->'taxRate')<>(case when p->'taxEnabled'='true'::jsonb then coalesce((p->>'taxRate')::numeric,15) else 0 end) then raise exception 'Additional price tax differs from catalog' using errcode='22023';end if;
   expected_price:=private.farmi_pricing_number(opt->'price')*mult;
  end if;
  base_price:=private.farmi_pricing_number(l->'baseUnitPrice');unit_price:=private.farmi_pricing_number(l->'unitPrice');unit_cost:=private.farmi_pricing_number(l->'unitCost');
  disc:=private.farmi_pricing_number(l->'discountPercent');rate:=private.farmi_pricing_number(l->'taxPercent');
  net:=private.farmi_pricing_number(l->'revenue');discount:=private.farmi_pricing_number(l->'discountAmount');tax:=private.farmi_pricing_number(l->'taxAmount');gross:=private.farmi_pricing_number(l->'lineTotal');line_cost:=private.farmi_pricing_number(l->'cost');profit:=private.farmi_pricing_number(l->'profit');
  if expected_price<=0 or expected_cost<0 or base_price<0 or unit_price<0 or unit_cost<0 or net<0 or tax<0 or discount<0 or gross<0 or line_cost<0 or disc<0 or disc>100 or rate not in (0,15,18) then raise exception 'Invalid sale price, cost, discount or tax' using errcode='22023';end if;
  if abs(base_price-expected_price)>0.000001 or abs(unit_cost-expected_cost)>0.000001 then raise exception 'Sale price or cost differs from current catalog' using errcode='22023';end if;
  -- Do not silently interpret a tax-inclusive catalog as a tax-exclusive price.
  if p->'priceIncludesTax'='true'::jsonb then raise exception 'Tax-inclusive catalog pricing requires review' using errcode='22023';end if;
  if p->'taxEnabled'='true'::jsonb then
   if not standard and not pos_v1 then raise exception 'Taxable product requires versioned POS pricing' using errcode='22023';end if;
   if coalesce(p->>'taxRate','') not in ('15','18') or rate is distinct from (p->>'taxRate')::numeric then raise exception 'Sale tax differs from catalog' using errcode='22023';end if;
  elsif p->'taxEnabled'='false'::jsonb and rate<>0 then raise exception 'Tax applied to catalog exempt product' using errcode='22023';
  end if;
  if not standard and rate<>0 and (not pos_v1 or p->'taxEnabled' is distinct from 'true'::jsonb) then raise exception 'POS tax differs from catalog' using errcode='22023';end if;
  -- Version 1 POS rounds base, discount and tax per line to the cent.
  -- Keep standard and historical POS pricing rules unchanged.
  if pos_v1 then
   expected_discount:=least(round(base_price*q+0.0000000001,2),round(base_price*q*disc/100+0.0000000001,2));
   expected_net:=round(base_price*q+0.0000000001,2)-expected_discount;
   expected_tax:=round(expected_net*rate/100+0.0000000001,2);
  else
   expected_discount:=base_price*q*disc/100;
   expected_net:=base_price*q-expected_discount;
   expected_tax:=net*rate/100;
  end if;
  if abs(discount-expected_discount)>0.000001 or abs(net-expected_net)>0.000001 or abs(net-unit_price*q)>0.000001 or abs(tax-expected_tax)>0.000001 or abs(gross-net-tax)>0.000001 or abs(line_cost-unit_cost*q)>0.000001 or abs(profit-net+line_cost)>0.000001 then raise exception 'Sale line pricing does not reconcile' using errcode='22023';end if;
  sum_gross:=sum_gross+gross;sum_cost:=sum_cost+line_cost;sum_profit:=sum_profit+profit;sum_tax:=sum_tax+tax;sum_discount:=sum_discount+discount;
 end loop;
 if abs(private.farmi_pricing_number(p_sale->'total')-sum_gross)>0.000001 or abs(private.farmi_pricing_number(p_sale->'cost')-sum_cost)>0.000001 or abs(private.farmi_pricing_number(p_sale->'profit')-sum_profit)>0.000001 or abs(private.farmi_pricing_number(p_sale->'taxTotal')-sum_tax)>0.000001 or abs(private.farmi_pricing_number(p_sale->'discountTotal')-sum_discount)>0.000001 then raise exception 'Sale pricing totals do not reconcile' using errcode='22023';end if;
end $$;
revoke all on function private.farmi_validate_sale_pricing(jsonb,jsonb) from public,anon,authenticated,service_role;


-- Synthetic product and sale only; no real records are touched.
do $test$
declare
 p jsonb:='{"id":991,"stock":4,"cost":10,"retail":20,"wholesale":15,"taxEnabled":true,"taxRate":15,"priceIncludesTax":false,"additionalPrices":[{"id":"special-a","name":"Especial","price":25,"marginPercent":60}]}';
 s jsonb:='{"type":"minorista","priceList":" especial ","posPricingVersion":1,"total":51.75,"cost":20,"profit":25,"taxTotal":6.75,"discountTotal":5,"items":[{"productId":991,"qty":2,"baseUnitsPerSale":1,"baseUnitPrice":25,"unitPrice":22.5,"unitCost":10,"revenue":45,"cost":20,"profit":25,"discountPercent":10,"discountAmount":5,"taxPercent":15,"taxAmount":6.75,"lineTotal":51.75}]}';
 bad jsonb; altered jsonb; packaged jsonb; box_sale jsonb;
begin
 perform private.farmi_validate_sale_pricing(jsonb_build_array(p),s);
 perform private.farmi_validate_sale_pricing(jsonb_build_array(p),(s-'posPricingVersion')||'{"type":"factura_estandar"}');
 foreach bad in array array[
   s||'{"priceList":"Desconocido"}',s||'{"priceList":"Precio de venta 1"}',
   s||'{"priceList":" PRECIO DE VENTA 1 "}',s||'{"type":"mayorista"}',
   s-'posPricingVersion',s||'{"taxTotal":0}',jsonb_set(s,'{items,0,baseUnitPrice}','24'),
   s||'{"total":50}'
 ] loop
  begin perform private.farmi_validate_sale_pricing(jsonb_build_array(p),bad);raise exception 'Invalid additional price accepted';exception when invalid_parameter_value then null;end;
 end loop;
 foreach altered in array array[
   p-'additionalPrices',
   p||'{"additionalPrices":[{"name":"Especial","price":0}]}',
   p||'{"additionalPrices":[{"name":"Especial","price":25},{"name":" especial ","price":30}]}',
   p||'{"additionalPrices":[{"name":"Especial","price":25,"units":2}]}',
   p||'{"additionalPrices":[{"name":"Especial","price":25,"taxRate":18}]}'
 ] loop
  begin perform private.farmi_validate_sale_pricing(jsonb_build_array(altered),s);raise exception 'Invalid catalog level accepted';exception when invalid_parameter_value then null;end;
 end loop;
 -- A valid named presentation scales the custom base-unit price, not the standard presentation price.
 packaged:=p||'{"unitInventoryEnabled":true,"unitPresentations":[{"name":"Caja","unitsPerPresentation":3,"retailPrice":59,"wholesalePrice":42}]}';
 box_sale:='{"type":"minorista","priceList":"Especial","posPricingVersion":1,"total":86.25,"cost":30,"profit":45,"taxTotal":11.25,"discountTotal":0,"items":[{"productId":991,"qty":1,"unit":"Caja","baseUnitsPerSale":3,"baseUnitPrice":75,"unitPrice":75,"unitCost":30,"revenue":75,"cost":30,"profit":45,"discountPercent":0,"discountAmount":0,"taxPercent":15,"taxAmount":11.25,"lineTotal":86.25}]}';
 perform private.farmi_validate_sale_pricing(jsonb_build_array(packaged),box_sale);
 begin perform private.farmi_validate_sale_pricing(jsonb_build_array(packaged),jsonb_set(box_sale,'{items,0,unit}','"Paquete"'));raise exception 'Unknown presentation accepted';exception when invalid_parameter_value then null;end;
 if has_function_privilege('authenticated','private.farmi_validate_sale_pricing(jsonb,jsonb)','EXECUTE') or has_function_privilege('anon','private.farmi_validate_sale_pricing(jsonb,jsonb)','EXECUTE') then raise exception 'Private pricing validator exposed';end if;
end $test$;
select 'Additional catalog levels, arithmetic, unknown/ambiguous rejection passed' as result;

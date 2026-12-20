-- No real account or transaction is required for these arithmetic and access tests.
do $test$
declare
 p jsonb:='{"id":991,"code":"AUDIT-ISV","name":"Synthetic ISV","stock":4,"cost":10,"retail":20,"wholesale":15,"taxEnabled":true,"taxRate":15,"priceIncludesTax":false}';
 s jsonb:='{"type":"minorista","posPricingVersion":1,"total":41.4,"cost":20,"profit":16,"taxTotal":5.4,"discountTotal":4,"items":[{"productId":991,"qty":2,"baseUnitsPerSale":1,"baseUnitPrice":20,"unitPrice":18,"unitCost":10,"revenue":36,"cost":20,"profit":16,"discountPercent":10,"discountAmount":4,"taxPercent":15,"taxAmount":5.4,"lineTotal":41.4}]}';
 bad jsonb; tiny jsonb; pp jsonb;
begin
 perform private.farmi_validate_sale_pricing(jsonb_build_array(p),s);
 perform private.farmi_validate_sale_pricing(jsonb_build_array(p||'{"taxRate":18}'),jsonb_set(s||'{"taxTotal":6.48,"total":42.48}','{items,0}',(s->'items'->0)||'{"taxPercent":18,"taxAmount":6.48,"lineTotal":42.48}'));
 foreach bad in array array[s-'posPricingVersion',s||'{"posPricingVersion":2}',s||'{"taxTotal":0}',s||'{"total":36}',jsonb_set(s,'{items,0,taxPercent}','0'),jsonb_set(s,'{items,0,taxAmount}','0'),jsonb_set(s,'{items,0,baseUnitPrice}','19')] loop
  begin perform private.farmi_validate_sale_pricing(jsonb_build_array(p),bad);raise exception 'Invalid POS tax accepted';exception when invalid_parameter_value then null;end;
 end loop;
 foreach pp in array array[p||'{"taxEnabled":false}',p-'taxEnabled',p||'{"priceIncludesTax":true}',p||'{"taxRate":18}',p-'taxRate'] loop
  begin perform private.farmi_validate_sale_pricing(jsonb_build_array(pp),s);raise exception 'Invalid catalog tax accepted';exception when invalid_parameter_value then null;end;
 end loop;
 tiny:='{"type":"minorista","posPricingVersion":1,"total":0.06,"cost":0,"profit":0.05,"taxTotal":0.01,"discountTotal":0,"items":[{"productId":991,"qty":1,"baseUnitsPerSale":1,"baseUnitPrice":0.05,"unitPrice":0.05,"unitCost":0,"revenue":0.05,"cost":0,"profit":0.05,"discountPercent":0,"discountAmount":0,"taxPercent":15,"taxAmount":0.01,"lineTotal":0.06}]}';
 perform private.farmi_validate_sale_pricing(jsonb_build_array(p||'{"retail":0.05,"cost":0}'),tiny);
 -- Existing standard and legacy untaxed POS stay on the previous precision policy.
 perform private.farmi_validate_sale_pricing(jsonb_build_array(p),(s-'posPricingVersion')||'{"type":"factura_estandar","priceList":"Precio de venta 1"}');
 perform private.farmi_validate_sale_pricing(jsonb_build_array(p||'{"taxEnabled":false}'),jsonb_set((s-'posPricingVersion')||'{"taxTotal":0,"total":36}','{items,0}',(s->'items'->0)||'{"taxPercent":0,"taxAmount":0,"lineTotal":36}'));
 if has_function_privilege('authenticated','private.farmi_validate_sale_pricing(jsonb,jsonb)','EXECUTE') or has_function_privilege('anon','private.farmi_validate_sale_pricing(jsonb,jsonb)','EXECUTE') then raise exception 'Private pricing helper exposed';end if;
end $test$;
select 'Versioned POS ISV, rounding, catalog guard and legacy pricing passed' as result;

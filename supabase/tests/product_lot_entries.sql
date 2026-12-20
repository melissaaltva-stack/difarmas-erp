-- Synthetic validation; the shared state changes in this block are always rolled back.
do $test$
declare base jsonb; seeded jsonb; p jsonb:='{"id":994000071,"name":"Synthetic product","stock":5}'::jsonb;
l jsonb:='{"id":"synthetic-opening","productId":994000071,"lotCode":"A","expiry":"2030-01-01","receivedAt":"2026-01-01T00:00:00Z","supplier":"Audit","unitCost":1,"quantityReceived":5,"quantityRemaining":5,"sourceReference":"APERTURA","opening":true}'::jsonb;
m jsonb; new_l jsonb; new_m jsonb; adjustment jsonb; patch jsonb; admin jsonb:='{"farmi_role":"Administrador"}'; sales_role jsonb:='{"farmi_role":"Ventas","farmi_permissions":["ventas"]}'; test_name text; accepted boolean;
begin
 begin
  m:=jsonb_build_object('id','synthetic-opening-move','lotId',l->'id','productId',p->'id','lotCode',l->'lotCode','expiry',l->'expiry','unitCost',l->'unitCost','type','Apertura','reference','APERTURA','quantity',5,'stockBefore',0,'stockAfter',5,'date','2026-01-01T00:00:00Z');
  select state into base from private.farmi_shared_inventory where singleton;
  seeded:=jsonb_build_object('products',coalesce(base->'products','[]')||jsonb_build_array(p),'inventoryLots',coalesce(base->'inventoryLots','[]')||jsonb_build_array(l),'lotKardex',coalesce(base->'lotKardex','[]')||jsonb_build_array(m),'fefoProductIds',coalesce(base->'fefoProductIds','[]')||jsonb_build_array(p->'id'));
  perform private.farmi_validate_fefo('{}',seeded,admin);
  perform set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',true);
  update private.farmi_shared_inventory set state=base||seeded where singleton;
  new_l:=l||'{"id":"synthetic-manual","lotCode":"B","expiry":"2031-01-01","quantityReceived":3,"quantityRemaining":3,"sourceReference":"ALTA MANUAL DE LOTE","opening":false}'::jsonb;
  new_m:=m||'{"id":"synthetic-manual-move","lotId":"synthetic-manual","lotCode":"B","expiry":"2031-01-01","type":"Ajuste","reference":"AJUSTE MANUAL","quantity":3,"stockAfter":3,"note":"Synthetic inventory count"}'::jsonb;
  adjustment:=jsonb_build_object('productId',p->'id','type','Ajuste','stockBefore',5,'stockAfter',8,'quantity',3,'note','Synthetic inventory count');
  foreach test_name in array array['valid','unauthorized','missing_kardex','missing_adjustment','wrong_stock','missing_reason'] loop
    patch:=jsonb_build_object('products',coalesce(base->'products','[]')||jsonb_build_array(p||'{"stock":8}'::jsonb),'inventoryLots',seeded->'inventoryLots'||jsonb_build_array(new_l),'lotKardex',seeded->'lotKardex'||jsonb_build_array(new_m),'inventoryMovements',coalesce(base->'inventoryMovements','[]')||jsonb_build_array(adjustment));
    if test_name='missing_kardex' then patch:=patch-'lotKardex';end if;
    if test_name='missing_adjustment' then patch:=patch-'inventoryMovements';end if;
    if test_name='wrong_stock' then patch:=jsonb_set(patch,array['products',(jsonb_array_length(patch->'products')-1)::text,'stock'],'9');end if;
    if test_name='missing_reason' then patch:=jsonb_set(patch,array['lotKardex',(jsonb_array_length(patch->'lotKardex')-1)::text,'note'],'""');end if;
    accepted:=true;
    begin perform private.farmi_validate_fefo('{}',patch,case when test_name='unauthorized' then sales_role else admin end);
    exception when invalid_parameter_value or insufficient_privilege then accepted:=false;end;
    if accepted is distinct from (test_name='valid') then raise exception 'Unexpected manual lot test: %',test_name;end if;
  end loop;
  raise exception using errcode='P7778',message='Rollback synthetic state';
 exception when sqlstate 'P7778' then null;
 end;
end
$test$;
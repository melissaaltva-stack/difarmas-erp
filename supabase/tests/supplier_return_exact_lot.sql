-- Isolated synthetic validator regression; fixtures are rolled back.
do $test$
declare
 inv jsonb; old_state jsonb; pending jsonb; sent jsonb; item jsonb; patch jsonb; changed jsonb; test_case text; accepted boolean;
 replacement jsonb; replacement_lot jsonb; replacement_movement jsonb; replacement_kardex jsonb;
 p jsonb:='{"id":881001,"name":"Synthetic product","stock":10,"cost":11}'::jsonb;
 a jsonb:='{"id":"supplier-a-lot","productId":881001,"lotCode":"A","expiry":"2028-01-01","receivedAt":"2026-12-01T12:00:00Z","supplier":"Supplier A","unitCost":10,"quantityReceived":5,"quantityRemaining":5,"sourceReference":"A-001","opening":false}';
 b jsonb:='{"id":"supplier-b-lot","productId":881001,"lotCode":"B","expiry":"2026-10-01","receivedAt":"2026-12-01T12:00:00Z","supplier":"Supplier B","unitCost":12,"quantityReceived":5,"quantityRemaining":5,"sourceReference":"B-001","opening":false}';
 move jsonb:='{"id":881020,"productId":881001,"type":"Ajuste","quantity":2,"stockBefore":10,"stockAfter":8,"unitCost":10,"referenceId":881010}';
 lm jsonb:='{"id":"supplier-lot-move","lotId":"supplier-a-lot","productId":881001,"productName":"Synthetic product","lotCode":"A","expiry":"2028-01-01","type":"Devolución a proveedor","quantity":2,"stockBefore":5,"stockAfter":3,"unitCost":10,"reference":"DEV-PROV-881010","date":"2027-01-02T12:00:00Z"}';
 meta jsonb:='{"farmi_active":true,"farmi_role":"Administrador","farmi_permissions":["compras","inventario"]}';
begin
 begin
 inv:=jsonb_build_object('products',jsonb_build_array(p),'inventoryLots',jsonb_build_array(a,b),'lotKardex','[]'::jsonb,'inventoryMovements','[]'::jsonb,'fefoProductIds',jsonb_build_array(881001));
 update private.farmi_shared_inventory set state=inv where singleton;
 if not found then raise exception 'Missing isolated shared inventory fixture';end if;
 old_state:='{"purchases":[{"id":881011,"supplier":"Supplier A","invoiceNumber":"A-001"},{"id":881012,"supplier":"Supplier B","invoiceNumber":"B-001"}],"purchaseCostHistory":[{"id":881111,"purchaseId":881011,"productId":881001,"supplier":"Supplier A","unitCost":10,"quantity":5,"lotCode":"A","expiry":"2028-01-01","date":"2026-12-01T12:00:00Z"},{"id":881112,"purchaseId":881012,"productId":881001,"supplier":"Supplier B","unitCost":12,"quantity":5,"lotCode":"B","expiry":"2026-10-01","date":"2026-12-01T12:00:00Z"}],"supplierReturns":[],"payables":[]}';
 item:='{"productId":881001,"quantity":2,"unitCost":10,"lotId":"supplier-a-lot","purchaseCostHistoryId":881111}';
 pending:=jsonb_build_object('id',881010,'supplier','Supplier A','purchaseReference','881011','status','Pendiente','reason','Synthetic','totalCost',20,'items',jsonb_build_array(item));
 foreach test_case in array array['valid_pending','no_lot','wrong_supplier','wrong_line','unknown_source'] loop
  changed:=case test_case when 'no_lot' then item-'lotId' when 'wrong_supplier' then item||'{"lotId":"supplier-b-lot"}' when 'wrong_line' then item||'{"purchaseCostHistoryId":881112}' else item end;
  if test_case='unknown_source' then update private.farmi_shared_inventory set state=jsonb_set(inv,'{inventoryLots,0,sourceReference}','"COMPRA"');end if;
  accepted:=false;
  begin perform private.farmi_validate_supplier_return(old_state,jsonb_build_object('supplierReturns',jsonb_build_array(pending||jsonb_build_object('items',jsonb_build_array(changed)))),meta);accepted:=true;
  exception when invalid_parameter_value or insufficient_privilege or unique_violation then null;end;
  if accepted is distinct from (test_case='valid_pending') then raise exception 'Unexpected pending case %',test_case;end if;
  update private.farmi_shared_inventory set state=inv;
 end loop;
 old_state:=old_state||jsonb_build_object('supplierReturns',jsonb_build_array(pending));
 sent:=pending||'{"status":"Enviado al proveedor"}';
 patch:=jsonb_build_object('supplierReturns',jsonb_build_array(sent),'products',jsonb_build_array(p||'{"stock":8}'),'inventoryMovements',jsonb_build_array(move),'inventoryLots',jsonb_build_array(a||'{"quantityRemaining":3}',b),'lotKardex',jsonb_build_array(lm));
 foreach test_case in array array['valid_dispatch','wrong_lot','unit_cost_mismatch','quantity_mismatch','missing_kardex'] loop
  changed:=case test_case
  when 'wrong_lot' then patch||jsonb_build_object('inventoryLots',jsonb_build_array(a,b||'{"quantityRemaining":3}'),'lotKardex',jsonb_build_array(lm||'{"lotId":"supplier-b-lot","lotCode":"B","expiry":"2026-10-01","unitCost":12}'))
  when 'unit_cost_mismatch' then patch||jsonb_build_object('lotKardex',jsonb_build_array(lm||'{"unitCost":12}'))
  when 'quantity_mismatch' then patch||jsonb_build_object('lotKardex',jsonb_build_array(lm||'{"quantity":1}'))
  when 'missing_kardex' then patch-'lotKardex'
  else patch end;
  accepted:=false;
  begin perform private.farmi_validate_supplier_return(old_state,changed,meta);perform private.farmi_validate_fefo(old_state,changed,meta);accepted:=true;
  exception when invalid_parameter_value or insufficient_privilege or unique_violation then null;end;
  if accepted is distinct from (test_case='valid_dispatch') then raise exception 'Unexpected dispatch case %',test_case;end if;
 end loop;
 -- A documented full replacement must create one NEW lot and preserve original purchase/debt.
 inv:=inv||jsonb_build_object('products',patch->'products','inventoryLots',patch->'inventoryLots','inventoryMovements',patch->'inventoryMovements','lotKardex',patch->'lotKardex');
 update private.farmi_shared_inventory set state=inv where singleton;
 old_state:=old_state||jsonb_build_object('supplierReturns',jsonb_build_array(sent));
 replacement:='{"lotId":"supplier-replacement-lot","lotCode":"NEW-A","expiry":"2099-01-01","document":"CAMBIO-A-01","receivedAt":"2027-01-02T12:00:00Z"}';
 replacement_lot:='{"id":"supplier-replacement-lot","productId":881001,"lotCode":"NEW-A","expiry":"2099-01-01","receivedAt":"2027-01-02T12:00:00Z","supplier":"Supplier A","unitCost":10,"quantityReceived":2,"quantityRemaining":2,"sourceReference":"DEV-PROV-881010","opening":false}';
 replacement_movement:='{"id":881021,"productId":881001,"type":"Compra","quantity":2,"stockBefore":8,"stockAfter":10,"unitCost":10,"referenceId":881010}';
 replacement_kardex:='{"id":"supplier-replacement-move","lotId":"supplier-replacement-lot","productId":881001,"productName":"Synthetic product","lotCode":"NEW-A","expiry":"2099-01-01","type":"Compra","quantity":2,"stockBefore":0,"stockAfter":2,"unitCost":10,"reference":"DEV-PROV-881010","date":"2027-01-02T12:00:00Z"}';
 patch:=jsonb_build_object('supplierReturns',jsonb_build_array(sent||jsonb_build_object('status','Cambio recibido','replacement',replacement)),'products',jsonb_build_array(p||'{"stock":10,"cost":10.8}'),'inventoryMovements',inv->'inventoryMovements'||jsonb_build_array(replacement_movement),'inventoryLots',inv->'inventoryLots'||jsonb_build_array(replacement_lot),'lotKardex',inv->'lotKardex'||jsonb_build_array(replacement_kardex));
 foreach test_case in array array['valid_replacement','missing_document','wrong_cost','missing_lot','expired_lot','wrong_supplier','missing_kardex'] loop
  changed:=case test_case
  when 'missing_document' then jsonb_set(patch,'{supplierReturns,0,replacement,document}','""')
  when 'wrong_cost' then jsonb_set(patch,'{inventoryLots,2,unitCost}','12')
  when 'missing_lot' then patch-'inventoryLots'
  when 'expired_lot' then jsonb_set(jsonb_set(patch,'{supplierReturns,0,replacement,expiry}','"2020-01-01"'),'{inventoryLots,2,expiry}','"2020-01-01"')
  when 'wrong_supplier' then jsonb_set(patch,'{inventoryLots,2,supplier}','"Supplier B"')
  when 'missing_kardex' then patch-'lotKardex'
  else patch end;
  accepted:=false;
  begin perform private.farmi_validate_supplier_return(old_state,changed,meta);perform private.farmi_validate_fefo(old_state,changed,meta);accepted:=true;
  exception when invalid_parameter_value or insufficient_privilege or unique_violation then if test_case='valid_replacement' then raise;end if;end;
  if accepted is distinct from (test_case='valid_replacement') then raise exception 'Unexpected replacement case %',test_case;end if;
 end loop;
 raise exception using errcode='P7777',message='Rollback synthetic fixtures';
 exception when sqlstate 'P7777' then null;end;
end $test$;
select 'Exact supplier lot: 17 scenarios passed' as result;

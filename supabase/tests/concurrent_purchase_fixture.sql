\set ON_ERROR_STOP on
-- Run after the other races, in the restored PostgreSQL container only.
create table public.audit_race_purchase_inputs (
  actor uuid primary key,
  inventory_revision uuid,
  personal_revision timestamptz,
  changed_products jsonb,
  patch jsonb,
  additions jsonb
);
revoke all on public.audit_race_purchase_inputs from public, anon, authenticated, service_role;

do $$
declare
  admin constant uuid := '11111111-1111-4111-8111-111111111111';
  buyer constant uuid := '22222222-2222-4222-8222-222222222222';
  product_id constant bigint := 99501004;
  supplier constant text := 'Proveedor concurrente FEFO';
  invoice constant text := 'AUDIT-RACE-FEFO';
  stamp timestamptz := clock_timestamp();
  purchase_expiry date := (stamp at time zone 'UTC')::date + 30;
  opening_expiry date := purchase_expiry + 90;
  actor uuid;
  snapshot jsonb;
  product jsonb;
  lot jsonb;
  ledger jsonb;
  purchase_id bigint := 99501300;
begin
  if current_database() <> 'farmi_race' or to_regclass('public.audit_race_sale_inputs') is null then
    raise exception 'Disposable race fixture required';
  end if;
  update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Compras","farmi_permissions":["compras","proveedores"]}' where id=buyer;

  set local role authenticated;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin)::text,true);
  snapshot := public.farmi_shared_inventory_read();
  product := jsonb_build_object('id',product_id,'code','AUDIT-RACE-FEFO','name','Producto FEFO de prueba','stock',1,'cost',10,'retail',20,'wholesale',15);
  perform public.farmi_shared_inventory_commit((snapshot->>'inventory_revision')::uuid,(snapshot->>'personal_revision')::timestamptz,
    jsonb_build_object('products',snapshot->'state'->'products'||jsonb_build_array(product)));
  snapshot := public.farmi_shared_inventory_read();
  lot := jsonb_build_object('id','race-fefo-opening','productId',product_id,'lotCode','OPEN','expiry',opening_expiry,'receivedAt',stamp,
    'supplier',supplier,'unitCost',10,'quantityReceived',1,'quantityRemaining',1,'sourceReference','APERTURA','opening',true);
  ledger := jsonb_build_object('id','race-fefo-opening-ledger','lotId','race-fefo-opening','productId',product_id,'lotCode','OPEN',
    'expiry',opening_expiry,'type','Apertura','quantity',1,'stockBefore',0,'stockAfter',1,'unitCost',10,'reference','APERTURA','date',stamp);
  perform public.farmi_shared_inventory_commit((snapshot->>'inventory_revision')::uuid,(snapshot->>'personal_revision')::timestamptz,
    jsonb_build_object('inventoryLots',coalesce(snapshot->'state'->'inventoryLots','[]')||jsonb_build_array(lot),
                      'lotKardex',coalesce(snapshot->'state'->'lotKardex','[]')||jsonb_build_array(ledger),
                      'fefoProductIds',coalesce(snapshot->'state'->'fefoProductIds','[]')||jsonb_build_array(product_id)));
  reset role;

  -- Both buyers prepare the same supplier invoice against the same shared revision.
  foreach actor in array array[admin,buyer] loop
    purchase_id := purchase_id + 1;
    set local role authenticated;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
    snapshot := public.farmi_shared_inventory_read();
    reset role;
    lot := jsonb_build_object('id','race-fefo-'||purchase_id,'productId',product_id,'lotCode','RECEIPT','expiry',purchase_expiry,
      'receivedAt',stamp,'supplier',supplier,'unitCost',10,'quantityReceived',2,'quantityRemaining',2,'sourceReference',invoice,'opening',false);
    ledger := jsonb_build_object('id','race-fefo-ledger-'||purchase_id,'lotId',lot->>'id','productId',product_id,'lotCode','RECEIPT',
      'expiry',purchase_expiry,'type','Compra','quantity',2,'stockBefore',0,'stockAfter',2,'unitCost',10,'reference',invoice,'date',stamp);
    insert into public.audit_race_purchase_inputs values(
      actor,(snapshot->>'inventory_revision')::uuid,(snapshot->>'personal_revision')::timestamptz,
      jsonb_build_array(product||'{"stock":3}'),
      jsonb_build_object('inventoryLots',coalesce(snapshot->'state'->'inventoryLots','[]')||jsonb_build_array(lot),
        'payables',coalesce(snapshot->'state'->'payables','[]')||jsonb_build_array(jsonb_build_object('id',purchase_id,'purchaseId',purchase_id,
          'supplier',supplier,'total',20,'paid',0,'dueDate',purchase_expiry,'invoiceNumber',invoice))),
      jsonb_build_object('purchases',jsonb_build_array(jsonb_build_object('id',purchase_id,'supplier',supplier,'total',20,
          'paymentMethod','Crédito','invoiceNumber',invoice,'date',stamp,'dueDate',purchase_expiry)),
        'purchaseCostHistory',jsonb_build_array(jsonb_build_object('id',purchase_id,'purchaseId',purchase_id,'productId',product_id,
          'supplier',supplier,'unitCost',10,'quantity',2,'date',stamp)),
        'inventoryMovements',jsonb_build_array(jsonb_build_object('id',purchase_id,'productId',product_id,'type','Compra','quantity',2,
          'stockBefore',1,'stockAfter',3,'unitCost',10,'referenceId',purchase_id,'date',stamp)),
        'lotKardex',jsonb_build_array(ledger))
    );
  end loop;
end $$;

do $$
declare input public.audit_race_purchase_inputs%rowtype; before_write jsonb;
begin
  select * into strict input from public.audit_race_purchase_inputs where actor='11111111-1111-4111-8111-111111111111';
  set local role authenticated;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',input.actor)::text,true);
  before_write := public.farmi_shared_inventory_read();
  begin
    perform public.farmi_candidate_purchase_incremental(input.inventory_revision,input.personal_revision,input.changed_products,input.patch,input.additions-'lotKardex');
    raise exception 'Received a FEFO lot without a Kardex movement';
  exception when invalid_parameter_value then
    if sqlerrm <> 'Lot balances do not reconcile with Kardex' then raise; end if;
  end;
  if public.farmi_shared_inventory_read() is distinct from before_write then
    raise exception 'Rejected FEFO receipt changed the snapshot';
  end if;
end $$;

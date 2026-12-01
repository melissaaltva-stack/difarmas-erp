-- Single-company inventory pilot. Legacy per-user snapshots remain untouched.
-- No automatic merge or initialization. An operator must choose the authoritative source.
create schema if not exists private;
create table if not exists private.farmi_shared_inventory (
 singleton boolean primary key default true check(singleton),
 revision uuid not null default gen_random_uuid(),
 state jsonb not null check(jsonb_typeof(state)='object'),
 updated_at timestamptz not null default now()
);
alter table private.farmi_shared_inventory enable row level security;
revoke all on private.farmi_shared_inventory from public, anon, authenticated;
create table if not exists private.farmi_inventory_audit (
 id bigint generated always as identity primary key,
 actor_id uuid not null,
 old_revision uuid not null,
 new_revision uuid not null,
 changed_fields text[] not null,
 created_at timestamptz not null default now()
);
alter table private.farmi_inventory_audit enable row level security;
revoke all on private.farmi_inventory_audit from public, anon, authenticated;

-- Consult current app metadata, not editable user metadata or stale permission claims.
create or replace function private.farmi_current_erp_access()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare meta jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select raw_app_meta_data into meta from auth.users where id=auth.uid()
 and (banned_until is null or banned_until<=now());
 if meta is null or meta->'farmi_active' is distinct from 'true'::jsonb
 or coalesce(meta->>'farmi_role','') not in ('Administrador','Supervisor','Ventas','Compras','Finanzas','Solo lectura') then
  raise exception 'Active ERP account required' using errcode='42501';
 end if;
 return meta;
end; $$;
revoke all on function private.farmi_current_erp_access() from public,anon,authenticated;

create or replace function private.farmi_has_module(meta jsonb, wanted text[])
returns boolean language sql immutable set search_path='' as $$
 select case
 when meta->>'farmi_role'='Administrador' then true
 when meta->>'farmi_role'='Solo lectura' then false
 else exists(select 1 from unnest(wanted) m where
   coalesce(meta->'farmi_permissions','[]'::jsonb) ? m
   and m=any(case meta->>'farmi_role'
    when 'Supervisor' then array['dashboard','facturacion_estandar','ventas','redes_sociales','clientes','cotizaciones','inventario','compras','finanzas','cuentas_cobrar','cuentas_pagar','reportes','asistente_ia','proveedores','rrhh','contabilidad']
    when 'Ventas' then array['dashboard','facturacion_estandar','ventas','redes_sociales','clientes','cotizaciones']
    when 'Compras' then array['dashboard','inventario','compras','proveedores']
    when 'Finanzas' then array['dashboard','facturacion_estandar','finanzas','cuentas_cobrar','cuentas_pagar','reportes','asistente_ia','compras','contabilidad']
    else array[]::text[] end))
 end
$$;
revoke all on function private.farmi_has_module(jsonb,text[]) from public,anon,authenticated;

create or replace function public.farmi_shared_inventory_read()
returns jsonb language plpgsql security definer set search_path='' as $$
declare meta jsonb; inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype;
begin
 meta:=private.farmi_current_erp_access();
 -- Only these roles need the common product catalog. A restricted custom role with
 -- no relevant module is denied the pilot rather than silently receiving stock.
 if meta->>'farmi_role'<>'Solo lectura' and not private.farmi_has_module(meta,array['inventario','ventas','facturacion_estandar','compras','cotizaciones','dashboard','reportes','finanzas','clientes','proveedores']) then
  raise exception 'Inventory read permission required' using errcode='42501';
 end if;
 select * into inv from private.farmi_shared_inventory where singleton;
 if not found then raise exception 'Shared inventory not initialized' using errcode='55000'; end if;
 select * into own from public.erp_state where user_id=auth.uid();
 return jsonb_build_object('state',coalesce(own.state,'{}'::jsonb)||inv.state,
   'inventory_revision',inv.revision,'personal_revision',own.updated_at);
end; $$;
revoke all on function public.farmi_shared_inventory_read() from public,anon,authenticated;
grant execute on function public.farmi_shared_inventory_read() to authenticated;

create or replace function public.farmi_shared_inventory_commit(p_inventory_revision uuid,p_personal_revision timestamptz,p_patch jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 meta jsonb; actor uuid:=auth.uid(); inv private.farmi_shared_inventory%rowtype; own public.erp_state%rowtype;
 personal jsonb; inv_patch jsonb:='{}'; own_patch jsonb:='{}'; next_inv jsonb; old_products jsonb; new_products jsonb;
 old_movements jsonb; new_movements jsonb; old_lots jsonb; new_lots jsonb;
 field text; value jsonb; allowed text[]; changed text[]:=array[]::text[]; can_inventory boolean; can_sales boolean; can_purchase boolean; next_rev uuid; own_rev timestamptz;
 inv_keys constant text[]:=array['products','inventoryMovements','inventoryLots','inventoryTransfers','lotKardex','fefoProductIds'];
begin
 meta:=private.farmi_current_erp_access();
 if meta->>'farmi_role'='Solo lectura' then raise exception 'Read-only account' using errcode='42501'; end if;
 if p_patch is null or jsonb_typeof(p_patch)<>'object' or octet_length(p_patch::text)>25000000 then raise exception 'Invalid patch' using errcode='22023'; end if;
 -- All writes acquire locks in the same order. No last-write-wins retry.
 select * into inv from private.farmi_shared_inventory where singleton for update;
 if not found then raise exception 'Shared inventory not initialized' using errcode='55000'; end if;
 if p_inventory_revision is distinct from inv.revision then raise exception 'Inventory revision conflict' using errcode='40001'; end if;
 select * into own from public.erp_state where user_id=actor for update;
 if p_personal_revision is distinct from own.updated_at then raise exception 'Personal revision conflict' using errcode='40001'; end if;
 personal:=coalesce(own.state,'{}'::jsonb);
 can_inventory:=private.farmi_has_module(meta,array['inventario']);
 can_sales:=private.farmi_has_module(meta,array['ventas','facturacion_estandar']);
 can_purchase:=private.farmi_has_module(meta,array['compras','proveedores']);
 for field,value in select key,v from jsonb_each(p_patch) j(key,v) loop
  if field=any(inv_keys) then
   if value is not distinct from inv.state->field then continue; end if;
   if not (can_inventory or can_sales or can_purchase) then raise exception 'Inventory write forbidden' using errcode='42501'; end if;
   if jsonb_typeof(value)<>'array' then raise exception 'Invalid inventory array' using errcode='22023'; end if;
   if field in ('inventoryTransfers','fefoProductIds') and not can_inventory then raise exception 'Inventory configuration forbidden' using errcode='42501'; end if;
   inv_patch:=inv_patch||jsonb_build_object(field,value);
   changed:=array_append(changed,field);
   continue;
  end if;
  if value is not distinct from personal->field then continue; end if;
  allowed:=case field
   when 'customers' then array['clientes','ventas','facturacion_estandar','cotizaciones']
   when 'quotes' then array['cotizaciones']
   when 'sales' then array['ventas','facturacion_estandar']
   when 'orders' then array['ventas','facturacion_estandar']
   when 'saleAdjustments' then array['ventas','facturacion_estandar']
   when 'missingProductRequests' then array['ventas','inventario','compras','reportes']
   when 'suppliers' then array['proveedores','compras']
   when 'purchases' then array['compras']
   when 'purchaseLogistics' then array['compras']
   when 'purchaseCostHistory' then array['compras']
   when 'supplierReturns' then array['proveedores','compras']
   when 'receivables' then array['cuentas_cobrar','finanzas','ventas','facturacion_estandar','clientes']
   when 'payables' then array['cuentas_pagar','finanzas','compras','proveedores']
   when 'paymentTransactions' then array['finanzas','cuentas_cobrar','cuentas_pagar','clientes','ventas']
   when 'expenses' then array['finanzas']
   when 'cashClosures' then array['finanzas']
   when 'cashMovements' then array['finanzas']
   when 'cashOpenings' then array['finanzas']
   when 'monthlyGoal' then array['dashboard','finanzas']
   when 'fixedExpenses' then array['finanzas']
   when 'accountingAccounts' then array['contabilidad']
   when 'accountingEntries' then array['contabilidad']
   when 'settings' then array['configuracion']
   else array[]::text[] end;
  if field='settings' and not private.farmi_has_module(meta,allowed) then
   -- POS increments only its own invoice sequence in the same transaction.
   if not can_sales or not (p_patch?'sales') or jsonb_typeof(personal->'settings') is distinct from 'object'
    or (value-'documentNumbering') is distinct from (personal->'settings'-'documentNumbering')
    or (value->'documentNumbering'-'factura') is distinct from (personal->'settings'->'documentNumbering'-'factura')
    or (value->'documentNumbering'->'factura'-'nextNumber') is distinct from (personal->'settings'->'documentNumbering'->'factura'-'nextNumber')
    or jsonb_typeof(value->'documentNumbering'->'factura'->'nextNumber') is distinct from 'number'
    or (value->'documentNumbering'->'factura'->>'nextNumber')::numeric <= coalesce((personal->'settings'->'documentNumbering'->'factura'->>'nextNumber')::numeric,0)
   then raise exception 'Settings write forbidden' using errcode='42501'; end if;
  elsif cardinality(allowed)=0 or not private.farmi_has_module(meta,allowed) then
   raise exception 'Module write forbidden: %',field using errcode='42501';
  end if;
  if field in ('monthlyGoal','fixedExpenses') then
   if jsonb_typeof(value)<>'number' then raise exception 'Invalid numeric field' using errcode='22023'; end if;
  elsif field='settings' then
   if jsonb_typeof(value)<>'object' then raise exception 'Invalid settings' using errcode='22023'; end if;
  elsif jsonb_typeof(value)<>'array' then raise exception 'Invalid module array' using errcode='22023';
  end if;
  own_patch:=own_patch||jsonb_build_object(field,value);
 end loop;
 next_inv:=inv.state||inv_patch;
 old_products:=coalesce(inv.state->'products','[]');
 new_products:=coalesce(next_inv->'products','[]');
 old_movements:=coalesce(inv.state->'inventoryMovements','[]');
 new_movements:=coalesce(next_inv->'inventoryMovements','[]');
 old_lots:=coalesce(inv.state->'inventoryLots','[]');
 new_lots:=coalesce(next_inv->'inventoryLots','[]');
 if inv_patch<>'{}'::jsonb then
  if exists(select 1 from jsonb_array_elements(new_products) p where jsonb_typeof(p->'id') is distinct from 'number' or jsonb_typeof(p->'stock') is distinct from 'number' or (p->>'stock')::numeric<0 or (p->>'stock')::numeric>9007199254740991 or (p->>'stock')::numeric<>trunc((p->>'stock')::numeric)) or
     exists(select 1 from jsonb_array_elements(new_products) p group by p->>'id' having count(*)>1) then raise exception 'Invalid product stock or identifier' using errcode='22023'; end if;
  if exists(select 1 from jsonb_array_elements(new_lots) l where jsonb_typeof(l->'quantityRemaining') is distinct from 'number' or (l->>'quantityRemaining')::numeric<0) then raise exception 'Invalid lot balance' using errcode='22023'; end if;
  -- Ledger entries cannot be modified or removed.
  if exists(select 1 from jsonb_array_elements(old_movements) m where not new_movements @> jsonb_build_array(m)) or
     exists(select 1 from jsonb_array_elements(coalesce(inv.state->'lotKardex','[]')) m where not coalesce(next_inv->'lotKardex','[]') @> jsonb_build_array(m))
  then raise exception 'Inventory history is immutable' using errcode='42501'; end if;
  if not can_inventory then
   if not ((can_sales and (own_patch?'sales' or own_patch?'orders' or own_patch?'saleAdjustments')) or (can_purchase and (own_patch?'purchases' or own_patch?'purchaseLogistics' or own_patch?'supplierReturns'))) then
    raise exception 'Stock changes require an authorized commercial operation' using errcode='42501';
   end if;
   -- Without inventory permission, a sale can change stock but not catalog data.
   if not can_purchase and (exists(select 1 from jsonb_array_elements(old_products) p where not exists(select 1 from jsonb_array_elements(new_products) n where n->'id'=p->'id' and n-'stock'=p-'stock'))
    or exists(select 1 from jsonb_array_elements(new_products) p where not exists(select 1 from jsonb_array_elements(old_products) n where n->'id'=p->'id' and n-'stock'=p-'stock'))) then
    raise exception 'Product catalog modification forbidden' using errcode='42501';
   end if;
   -- All stock changes must match newly appended movement deltas.
   if exists(
    with before_stock as (select p->>'id' id,(p->>'stock')::numeric qty from jsonb_array_elements(old_products) p),
    after_stock as (select p->>'id' id,(p->>'stock')::numeric qty from jsonb_array_elements(new_products) p),
    deltas as (select m->>'productId' id,sum((m->>'stockAfter')::numeric-(m->>'stockBefore')::numeric) qty from jsonb_array_elements(new_movements) m where not old_movements @> jsonb_build_array(m) group by 1)
    select 1 from before_stock b full join after_stock a using(id) full join deltas d using(id)
    where coalesce(a.qty,0)-coalesce(b.qty,0)<>coalesce(d.qty,0)
   ) then raise exception 'Stock and movements do not reconcile' using errcode='22023'; end if;
  end if;
  next_rev:=gen_random_uuid();
  update private.farmi_shared_inventory set state=next_inv,revision=next_rev,updated_at=clock_timestamp() where singleton;
  insert into private.farmi_inventory_audit(actor_id,old_revision,new_revision,changed_fields) values(actor,inv.revision,next_rev,changed);
 else next_rev:=inv.revision; end if;
 if own_patch<>'{}'::jsonb then
  own_rev:=greatest(clock_timestamp(),coalesce(own.updated_at,'-infinity'::timestamptz)+interval '1 microsecond');
  if own.updated_at is null then
   insert into public.erp_state(user_id,state,updated_at) values(actor,personal||own_patch,own_rev);
  else
   update public.erp_state set state=personal||own_patch,updated_at=own_rev where user_id=actor;
  end if;
 else own_rev:=own.updated_at; end if;
 return jsonb_build_object('inventory_revision',next_rev,'personal_revision',own_rev);
end; $$;
revoke all on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.farmi_shared_inventory_commit(uuid,timestamptz,jsonb) to authenticated;

\set ON_ERROR_STOP on
update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id='22222222-2222-4222-8222-222222222222';
update public.erp_state set state=jsonb_set(state,'{settings}','{"businessName":"Test"}') where user_id='22222222-2222-4222-8222-222222222222';
set role authenticated;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',false);
do $$ declare r jsonb; p jsonb; begin
r:=public.farmi_shared_inventory_read();
p:=jsonb_build_object('sales',coalesce(r->'state'->'sales','[]')||'[{"id":2,"invoiceNumber":"POS-DEFAULTS-TEST"}]'::jsonb,'settings','{"businessName":"Test","documentNumbering":{"factura":{"prefix":"FAC-","nextNumber":2},"orden_compra":{"prefix":"OC-","nextNumber":1},"nota_debito":{"prefix":"ND-","nextNumber":1},"nota_credito":{"prefix":"NC-","nextNumber":1},"orden_entrega":{"prefix":"OE-","nextNumber":1}}}'::jsonb);
perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,p);
r:=public.farmi_shared_inventory_read();
if (r->'state'->'settings'->'documentNumbering'->'factura'->>'nextNumber')::int<>2 then raise exception 'First POS sequence not persisted'; end if;
begin
perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('settings',jsonb_set(r->'state'->'settings','{businessName}','"Unauthorized"')));
raise exception 'Unauthorized settings accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'First POS numbering and settings authorization passed' as result;

\set ON_ERROR_STOP on
-- Existing synthetic users and issued legacy numbers from previous tests.
set role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111"}',false);
do $$ declare r jsonb;c jsonb; oldsales jsonb; begin
 r:=public.farmi_shared_inventory_read(); c:=public.farmi_next_invoice_number('standard');
 oldsales:=coalesce(r->'state'->'sales','[]');
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('sales',oldsales||jsonb_build_array(jsonb_build_object('id',91901,'type','factura_estandar','invoiceNumber',c->>'number'))));
 r:=public.farmi_shared_inventory_read();
 if (public.farmi_next_invoice_number('standard')->>'sequence')::bigint<>(c->>'sequence')::bigint+1 then raise exception 'Central sequence did not advance';end if;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('sales',r->'state'->'sales'||jsonb_build_array(jsonb_build_object('id',91902,'type','factura_estandar','invoiceNumber',c->>'number'))));raise exception 'Old number accepted';exception when serialization_failure then null;end;
 begin perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('sales',oldsales));raise exception 'Issued sale removed';exception when insufficient_privilege then null;end;
 begin perform private.farmi_shared_inventory_commit_core((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,'{}');raise exception 'Core bypass exposed';exception when insufficient_privilege then null;end;
end $$;
reset role;
update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas","facturacion_estandar"]}' where id='22222222-2222-4222-8222-222222222222';
set role authenticated;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222"}',false);
do $$ declare r jsonb;c jsonb;begin
 r:=public.farmi_shared_inventory_read();c:=public.farmi_next_invoice_number('standard');
 if (c->>'sequence')::bigint<100002038 then raise exception 'Other account did not see issued number';end if;
 c:=public.farmi_next_invoice_number('pos');
 perform public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('sales',coalesce(r->'state'->'sales','[]')||jsonb_build_array(jsonb_build_object('id',91903,'type','minorista','invoiceNumber',c->>'number')),'settings',jsonb_set(r->'state'->'settings','{documentNumbering,factura,nextNumber}',to_jsonb((c->>'sequence')::bigint+1))));
 if (public.farmi_next_invoice_number('pos')->>'sequence')::bigint<>(c->>'sequence')::bigint+1 then raise exception 'POS sequence did not advance';end if;
end $$;
reset role;
select 'Company invoice numbering tests passed' as result;

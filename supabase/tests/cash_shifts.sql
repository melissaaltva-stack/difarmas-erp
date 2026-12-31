-- Disposable test DB only. Roll back every synthetic shift and transaction.
begin;
create temp table shift_fixture(user_id uuid primary key,state jsonb not null);
create trigger shift_fixture_guard after insert or update of state on shift_fixture for each row execute function private.farmi_record_cash_shift_entries();
do $test$
declare a uuid:='11111111-1111-4111-8111-111111111111'; b uuid:='22222222-2222-4222-8222-222222222222';
 sh1 uuid:='a1111111-1111-4111-8111-111111111111';sh2 uuid:='a2222222-2222-4222-8222-222222222222';sh3 uuid:='a3333333-3333-4333-8333-333333333333';r jsonb;s jsonb;old jsonb;ret jsonb;blocked boolean;scenario text;
begin
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id=b;
 -- Historical rows are never assigned to a shift.
 update private.farmi_cash_shift_control set enabled=false where singleton;
 insert into shift_fixture values(a,'{"sales":[{"id":1,"type":"minorista","payment":"Efectivo","total":1000}],"cashMovements":[],"settings":{}}'),(b,'{"sales":[],"settings":{}}');
 update private.farmi_cash_shift_control set enabled=true where singleton;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_cash_shift_status(false);if r->'current' is distinct from 'null'::jsonb then raise exception 'Unexpected historical shift';end if;
 old:=(select state from shift_fixture where user_id=a);
 s:='{"id":2,"type":"minorista","payment":"Efectivo","total":50,"invoiceNumber":"SIM-2"}';
 begin update shift_fixture set state=old||jsonb_build_object('sales',old->'sales'||jsonb_build_array(s)) where user_id=a;raise exception 'POS without opening accepted';exception when insufficient_privilege then null;end;
 r:=public.farmi_open_cash_shift(sh1,100);
 if r->'current'->>'id'<>sh1::text or (r->'current'->>'expected')::numeric<>100 then raise exception 'Incorrect opening';end if;
 r:=public.farmi_open_cash_shift(sh1,100);if (r->'current'->>'opening')::numeric<>100 then raise exception 'Opening retry changed amount';end if;
 begin perform public.farmi_open_cash_shift(sh3,999);raise exception 'Double open accepted';exception when unique_violation then null;end;
 begin perform public.farmi_open_cash_shift(sh1,101);raise exception 'Conflicting retry accepted';exception when insufficient_privilege then null;end;
 foreach scenario in array array['missing','wrong','other_actor'] loop
  if scenario='other_actor' then perform set_config('request.jwt.claims',jsonb_build_object('sub',b)::text,true);end if;
  begin
   update shift_fixture set state=old||jsonb_build_object('sales',old->'sales'||jsonb_build_array(s||case when scenario='missing' then '{}'::jsonb when scenario='wrong' then jsonb_build_object('cashShiftId',sh2) else jsonb_build_object('cashShiftId',sh1) end)) where user_id=a;
   raise exception 'Invalid shift sale accepted: %',scenario;
  exception when insufficient_privilege then null;end;
 end loop;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 update shift_fixture set state=old||jsonb_build_object('sales',old->'sales'||jsonb_build_array(s||jsonb_build_object('cashShiftId',sh1))) where user_id=a;
 update shift_fixture set state=state||jsonb_build_object('sales',state->'sales'||jsonb_build_array(jsonb_build_object('id',3,'type','mayorista','payment','Mixto','total',100,'cashShiftId',sh1,'payments','[{"kind":"cash","amount":30,"received":40},{"kind":"other","amount":70,"received":70}]'::jsonb)),
 'cashMovements','[{"id":4,"type":"Entrada","category":"Otros","amount":5},{"id":5,"type":"Salida","category":"Banco","amount":80},{"id":6,"type":"Salida","category":"Otros","amount":10}]'::jsonb,
 'expenses','[{"id":7,"paymentMethod":"Efectivo","amount":4}]'::jsonb,
 'purchases','[{"id":8,"paymentMethod":"Efectivo","total":9}]'::jsonb,
 'paymentTransactions','[{"id":9,"type":"Cobro","amount":12,"paymentMethod":"Efectivo"},{"id":10,"type":"Pago proveedor","amount":3,"paymentMethod":"Efectivo"},{"id":11,"type":"Cobro","amount":99,"paymentMethod":"Efectivo","cashCollectorId":"other"}]'::jsonb) where user_id=a;
 r:=public.farmi_cash_shift_status(false);
 if (r->'current'->>'expected')::numeric<>171 or (r->'current'->>'posSales')::int<>2 or (r->'current'->>'cashSales')::numeric<>80 then raise exception 'Expected cash mismatch %',r->'current';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b)::text,true);
 r:=public.farmi_cash_shift_status(false);if r->'current' is distinct from 'null'::jsonb or jsonb_array_length(r->'history')<>0 then raise exception 'Other user shift leaked';end if;
 begin perform public.farmi_cash_shift_status(true);raise exception 'Unauthorized company review';exception when insufficient_privilege then null;end;
 begin perform public.farmi_close_cash_shift(sh1,171,'');raise exception 'Cross-user close accepted';exception when insufficient_privilege then null;end;
 r:=public.farmi_open_cash_shift(sh2,0);if (r->'current'->>'opening')::numeric<>0 then raise exception 'Zero opening rejected';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 begin perform public.farmi_close_cash_shift(sh1,170,'Diferencia','{"bills":{"100":1},"coins":0}');raise exception 'False denomination sum accepted';exception when invalid_parameter_value then null;end;
 r:=public.farmi_close_cash_shift(sh1,170,'Diferencia','{"bills":{"100":1,"50":1,"20":1},"coins":0}');if r->'current' is distinct from 'null'::jsonb or (r->'history'->0->>'difference')::numeric<>-1 or (r->'history'->0->'countDetails'->'bills'->>'100')::numeric<>1 then raise exception 'Close mismatch %',r;end if;
 r:=public.farmi_close_cash_shift(sh1,170,'Diferencia','{"bills":{"100":1,"50":1,"20":1},"coins":0}');if (r->'history'->0->>'counted')::numeric<>170 then raise exception 'Close retry failed';end if;
 begin perform public.farmi_close_cash_shift(sh1,171,'Diferencia');raise exception 'Closed shift mutated';exception when insufficient_privilege then null;end;
 r:=public.farmi_open_cash_shift(sh3,20);if (r->'current'->>'expected')::numeric<>20 then raise exception 'Old cash leaked into new shift';end if;
 begin update shift_fixture set state=state||jsonb_build_object('sales',state->'sales'||jsonb_build_array(jsonb_build_object('id',12,'type','minorista','total',10,'payment','Efectivo','cashShiftId',sh1))) where user_id=a;raise exception 'Old shift sale accepted';exception when insufficient_privilege then null;end;
 begin
  update shift_fixture set state=state||jsonb_build_object('sales',state->'sales'||jsonb_build_array(jsonb_build_object('id',13,'type','minorista','total',10,'payment','Efectivo','cashShiftId',sh3))) where user_id=a;
  raise exception using errcode='P7777',message='Simulate downstream guard failure';
 exception when sqlstate 'P7777' then null;end;
 r:=public.farmi_cash_shift_status(true);if (r->'current'->>'expected')::numeric<>20 or jsonb_array_length(r->'history')<>3 then raise exception 'Rollback or admin history failed';end if;
 if has_table_privilege('authenticated','private.farmi_cash_shifts','INSERT') or has_table_privilege('authenticated','private.farmi_cash_shift_entries','SELECT') then raise exception 'Private shift table exposed';end if;
end $test$;
rollback;
select 'Cash shifts: independent opening, ledger, closing, ownership, stale shift and rollback passed' as result;

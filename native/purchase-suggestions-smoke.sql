do $test$
declare p jsonb:='{"id":123,"name":"Ficticio","code":"FICT","stock":12,"minStock":5}'; lots jsonb:='[{"productId":123,"expiry":"2099-01-01","quantityRemaining":8},{"productId":123,"expiry":"2000-01-01","quantityRemaining":4}]';r jsonb;
begin
 r:=private.farmi_native_replenishment(p,lots,60,3,60,30,'2026-12-14',true);
 if r->'suggested' is distinct from '19'::jsonb or r->'sellable' is distinct from '8'::jsonb or r->'coverageDays' is distinct from '8'::jsonb then raise exception 'Rotation calculation mismatch';end if;
 r:=private.farmi_native_replenishment(p,lots,0,0,60,30,'2026-12-14',true);
 if r->'suggested' is distinct from 'null'::jsonb then raise exception 'Invented demand';end if;
 r:=private.farmi_native_replenishment(p,lots,60,0,60,30,'2026-12-14',false);
 if r->'suggested' is distinct from 'null'::jsonb then raise exception 'Unreconciled stock used';end if;
 if farmi_native_auth.purchase_suggestions(repeat('0',64),60,30,'',0) is not null then raise exception 'Anonymous planning accepted';end if;
end $test$;

do $test$
declare p jsonb:='{"id":123,"name":"Ficticio","code":"FICT","stock":12,"retail":20,"wholesale":15,"taxEnabled":true,"taxRate":15}'; lots jsonb:='[{"id":"expired","productId":123,"lotCode":"EXP","expiry":"2000-01-01","receivedAt":"1999-01-01T00:00:00Z","quantityRemaining":4},{"id":"later","productId":123,"lotCode":"LATE","expiry":"2099-12-01","receivedAt":"2020-01-01T00:00:00Z","quantityRemaining":5},{"id":"early","productId":123,"lotCode":"EARLY","expiry":"2099-01-01","receivedAt":"2020-01-01T00:00:00Z","quantityRemaining":3}]';r jsonb;
begin
 r:=private.farmi_native_pos_line(p,lots,5,'retail','2026-12-14');
 if r->'total' is distinct from '115'::jsonb or r->'tax' is distinct from '15'::jsonb or r#>>'{allocations,0,lotId}' is distinct from 'early' or r#>'{allocations,0,quantity}' is distinct from '3'::jsonb or r#>'{allocations,1,quantity}' is distinct from '2'::jsonb then raise exception 'POS preview FEFO or tax mismatch';end if;
 r:=private.farmi_native_pos_line(p,lots,9,'retail','2026-12-14');
 if r->'insufficient' is distinct from 'true'::jsonb or r->'available' is distinct from '8'::jsonb then raise exception 'Expired stock accepted';end if;
 r:=private.farmi_native_pos_line(p,lots,2,'wholesale','2026-12-14');
 if r->'total' is distinct from '34.5'::jsonb then raise exception 'Wholesale price mismatch';end if;
 if private.farmi_native_pos_line(p||'{"stock":13}',lots,1,'retail','2026-12-14') is distinct from '{"notEligible":true}'::jsonb then raise exception 'Unreconciled lot accepted';end if;
 if farmi_native_auth.pos_preview(repeat('0',64),null,'[]') is not null then raise exception 'Anonymous POS accepted';end if;
end $test$;

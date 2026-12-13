\set ON_ERROR_STOP on
savepoint company_fiscal_control_fixture;
do $test$
declare s jsonb; t jsonb; adj jsonb; w jsonb; r jsonb; a uuid:='11111111-1111-4111-8111-111111111111'; b uuid:='22222222-2222-4222-8222-222222222222';
begin
 s:='{"id":1,"invoiceNumber":"FISC-A","type":"factura_estandar","date":"2026-11-30T18:00:00Z","total":230,"taxTotal":30,"items":[{"productId":1,"qty":2,"taxPercent":15,"revenue":200,"taxAmount":30,"lineTotal":230}]}';
 t:='{"id":1,"invoiceNumber":"FISC-B","type":"factura_estandar","date":"2026-12-01T18:00:00Z","total":218,"taxTotal":18,"items":[{"productId":2,"qty":1,"taxPercent":18,"revenue":100,"taxAmount":18,"lineTotal":118},{"productId":3,"qty":1,"taxPercent":0,"revenue":100,"taxAmount":0,"lineTotal":100}]}';
 adj:='{"id":2,"saleId":1,"invoiceNumber":"FISC-A","type":"Devolución parcial","date":"2026-12-01T18:00:00Z","amount":115,"netAmount":100,"taxAmount":15,"items":[{"productId":1,"quantity":1,"netAmount":100,"taxAmount":15}]}';
 w:=jsonb_build_array(jsonb_build_object('ownerId','A','state',jsonb_build_object('sales',jsonb_build_array(s),'saleAdjustments',jsonb_build_array(adj))),jsonb_build_object('ownerId','B','state',jsonb_build_object('sales',jsonb_build_array(t),'saleAdjustments','[]'::jsonb)));
 r:=private.farmi_company_fiscal_control_rows(w,'2026-12-01','2026-12-31');
 if r->>'complete' is distinct from 'true' or r->'sales'<>'1'::jsonb or r->'adjustments'<>'1'::jsonb or r->'totals' is distinct from '{"base0":100,"base15":-100,"base18":100,"tax15":-15,"tax18":18,"total":103}'::jsonb then raise exception 'Company ISV consolidation mismatch: %',r;end if;
 r:=private.farmi_company_fiscal_control_rows(jsonb_set(w,'{1,state,sales,0,invoiceNumber}','" fisc-a "'),'2026-11-01','2026-12-31');
 if r->>'complete' is distinct from 'false' or r->'unreconciled'<>'3'::jsonb or r->'totals'->'total'<>'0'::jsonb then raise exception 'Duplicate invoice included';end if;
 r:=private.farmi_company_fiscal_control_rows(w #- '{1,state,sales,0,taxTotal}','2026-12-01','2026-12-31');
 if r->'unreconciled'<>'1'::jsonb or r->'totals'->'base0'<>'0'::jsonb then raise exception 'Missing tax classified as zero';end if;
 r:=private.farmi_company_fiscal_control_rows(jsonb_set(w,'{0,state,saleAdjustments}',jsonb_build_array(adj,adj||'{"id":3}',adj||'{"id":4}')),'2026-12-01','2026-12-31');
 if r->'unreconciled'<>'3'::jsonb or r->'totals'->'total'<>'218'::jsonb then raise exception 'Excessive returns accepted';end if;
 r:=private.farmi_company_fiscal_control_rows(jsonb_set(w,'{0,state,saleAdjustments,0,items,0,quantity}','2'),'2026-12-01','2026-12-31');
 if r->'unreconciled'<>'1'::jsonb then raise exception 'Forged return quantity accepted';end if;
 r:=private.farmi_company_fiscal_control_rows(jsonb_set(w,'{1,state,sales}','{}'),'2026-12-01','2026-12-31');
 if r->'totals' is distinct from 'null'::jsonb or r->'invalidWorkspaces'<>'1'::jsonb then raise exception 'Invalid workspace silently ignored';end if;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Administrador"}' where id=a;
 update auth.users set raw_app_meta_data='{"farmi_active":true,"farmi_role":"Ventas","farmi_permissions":["ventas"]}' where id=b;
 execute 'set local role authenticated';perform set_config('request.jwt.claims',jsonb_build_object('sub',a)::text,true);
 r:=public.farmi_company_fiscal_control('2026-11-01','2026-11-30');
 if r->>'scope' is distinct from 'company-fiscal-control' then raise exception 'Admin report unavailable';end if;
 begin perform public.farmi_company_fiscal_control('2026-02-31','2026-11-30');raise exception 'Invalid date accepted';exception when invalid_parameter_value then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b)::text,true);
 begin perform public.farmi_company_fiscal_control('2026-11-01','2026-11-30');raise exception 'Sales user received company tax report';exception when insufficient_privilege then null;end;
 execute 'reset role';
 if has_function_privilege('anon','public.farmi_company_fiscal_control(text,text)','EXECUTE') or has_function_privilege('service_role','public.farmi_company_fiscal_control(text,text)','EXECUTE') or has_function_privilege('authenticated','private.farmi_company_fiscal_control_rows(jsonb,date,date)','EXECUTE') then raise exception 'Company fiscal report privilege leak';end if;
end $test$;
rollback to savepoint company_fiscal_control_fixture;
release savepoint company_fiscal_control_fixture;
select 'Company fiscal control isolation and reconciliation checks passed' as result;

\set ON_ERROR_STOP on
-- Test actual trigger on a disposable table, without changing account history.
create temporary table return_line_fixture(state jsonb);
create trigger test_return_lines before insert or update of state on return_line_fixture for each row execute function private.farmi_guard_return_lines();
do $test$
declare invoice jsonb; exempt jsonb; taxed jsonb; adjustment jsonb; patch jsonb; scenario text; expected text; actual text; original jsonb;
begin
 exempt:='{"productId":1,"qty":2,"unitPrice":100,"unitCost":60,"taxAmount":0,"taxPercent":0,"baseUnitsPerSale":1}';
 taxed:='{"productId":2,"qty":2,"unitPrice":100,"unitCost":60,"taxAmount":30,"taxPercent":15,"baseUnitsPerSale":1}';
 invoice:=jsonb_build_object('id',1,'taxTotal',30,'items',jsonb_build_array(exempt,taxed));
 adjustment:='{"id":1,"saleId":1,"items":[{"productId":1,"quantity":1,"unitPrice":100,"unitCost":60,"baseUnitsPerSale":1}],"amount":100}';
 foreach scenario in array array['valid_exempt','taxed','forged_price','forged_cost','missing_cost','wrong_presentation','ambiguous_line','missing_tax','tax_mismatch','legacy_exempt'] loop
  original:=case scenario when 'ambiguous_line' then jsonb_set(invoice,'{items}',jsonb_build_array(exempt,exempt,taxed)) when 'missing_tax' then jsonb_set(invoice,'{items}',jsonb_build_array(exempt-'taxAmount',taxed)) when 'tax_mismatch' then invoice||'{"taxTotal":50}' when 'legacy_exempt' then jsonb_build_object('id',1,'items',jsonb_build_array(exempt-'taxAmount'-'taxPercent')) else invoice end;
  patch:=case scenario when 'taxed' then jsonb_set(adjustment,'{items,0,productId}','2') when 'forged_price' then jsonb_set(adjustment,'{items,0,unitPrice}','101') when 'forged_cost' then jsonb_set(adjustment,'{items,0,unitCost}','61') when 'missing_cost' then adjustment #- '{items,0,unitCost}' when 'wrong_presentation' then jsonb_set(adjustment,'{items,0,baseUnitsPerSale}','10') else adjustment end;
  expected:=case when scenario in ('valid_exempt','legacy_exempt') then 'P7790' else '22023' end;
  delete from return_line_fixture;
  insert into return_line_fixture values(jsonb_build_object('sales',jsonb_build_array(original),'saleAdjustments','[]'::jsonb));
  begin
   update return_line_fixture set state=state||jsonb_build_object('saleAdjustments',jsonb_build_array(patch));
   raise exception using errcode='P7790',message='Rollback fixture';
  exception when others then actual:=SQLSTATE;if actual is distinct from expected then raise exception 'Return line %: expected %, got %: %',scenario,expected,actual,SQLERRM;end if;end;
 end loop;
end $test$;
drop table return_line_fixture;
select '10 return source line scenarios passed' as result;

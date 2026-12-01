-- Protect new adjustment source amounts at storage boundary. Legacy rows are not rewritten.
-- Until an adjustment carries reconciled gross and tax amounts, taxable lines are not supported.
create or replace function private.farmi_guard_return_lines()
returns trigger language plpgsql security invoker set search_path='' as $$
declare old_rows jsonb:='[]'; new_rows jsonb; old_sales jsonb:='[]'; adj jsonb; sold jsonb; item jsonb; line jsonb; matches int; tax_total numeric; allocated_tax numeric;
begin
 if TG_OP='UPDATE' then old_rows:=coalesce(OLD.state->'saleAdjustments','[]');old_sales:=coalesce(OLD.state->'sales','[]');end if;
 new_rows:=coalesce(NEW.state->'saleAdjustments','[]');
 if new_rows is not distinct from old_rows then return NEW;end if;
 if jsonb_typeof(new_rows) is distinct from 'array' or jsonb_typeof(old_rows) is distinct from 'array' then raise exception 'Invalid return history' using errcode='22023';end if;
 for adj in select value from jsonb_array_elements(new_rows) where not old_rows @> jsonb_build_array(value) loop
  select s into sold from jsonb_array_elements(old_sales) s where s->'id'=adj->'saleId';
  if sold is null or jsonb_typeof(sold->'items') is distinct from 'array' or jsonb_typeof(adj->'items') is distinct from 'array' then raise exception 'Original return lines required' using errcode='22023';end if;
  tax_total:=coalesce((sold->>'taxTotal')::numeric,0);
  select coalesce(sum((l->>'taxAmount')::numeric),0) into allocated_tax from jsonb_array_elements(sold->'items') l where jsonb_typeof(l->'taxAmount')='number';
  for item in select value from jsonb_array_elements(adj->'items') loop
   select count(*) into matches from jsonb_array_elements(sold->'items') l where l->'productId'=item->'productId' and coalesce(l->'baseUnitsPerSale','1'::jsonb)=coalesce(item->'baseUnitsPerSale','1'::jsonb);
   if matches<>1 then raise exception 'Ambiguous return source line' using errcode='22023';end if;
   select l into line from jsonb_array_elements(sold->'items') l where l->'productId'=item->'productId' and coalesce(l->'baseUnitsPerSale','1'::jsonb)=coalesce(item->'baseUnitsPerSale','1'::jsonb);
   if coalesce((line->>'taxAmount')::numeric,0)>0 or coalesce((line->>'taxPercent')::numeric,0)>0 or (tax_total>0 and (abs(tax_total-allocated_tax)>0.011 or exists(select 1 from jsonb_array_elements(sold->'items') l where jsonb_typeof(l->'taxAmount') is distinct from 'number' or (l->>'taxAmount')::numeric<0))) then raise exception 'Return requires tax reconciliation' using errcode='22023';end if;
   if jsonb_typeof(item->'unitPrice') is distinct from 'number' or jsonb_typeof(item->'unitCost') is distinct from 'number' or jsonb_typeof(line->'unitPrice') is distinct from 'number' or jsonb_typeof(line->'unitCost') is distinct from 'number' or abs((item->>'unitPrice')::numeric-(line->>'unitPrice')::numeric)>0.000001 or abs((item->>'unitCost')::numeric-(line->>'unitCost')::numeric)>0.000001 then raise exception 'Return price or cost differs from invoice' using errcode='22023';end if;
  end loop;
 end loop;
 return NEW;
end $$;
revoke all on function private.farmi_guard_return_lines() from public,anon,authenticated;
create trigger farmi_guard_return_lines before insert or update of state on public.erp_state for each row execute function private.farmi_guard_return_lines();

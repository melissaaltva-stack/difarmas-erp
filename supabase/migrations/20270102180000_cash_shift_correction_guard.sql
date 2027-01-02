-- Staged: keep historical and unverified corrections out of subsequent shift balances.
-- No backfill: a movement without a unique original physical ledger entry is ambiguous.
create or replace function private.farmi_cash_correction_eligible(p_owner uuid,p_rows jsonb,p_id text)
returns boolean language sql stable set search_path='' as $$
 select
  (select count(*)=1 from jsonb_array_elements(p_rows) m where m->>'id'=p_id)
  and not exists(select 1 from jsonb_array_elements(p_rows) m where m->>'cashCorrectionOf'=p_id)
  and exists(
   select 1 from jsonb_array_elements(p_rows) m
   where m->>'id'=p_id and m->>'category' in ('Otros','Aporte','Retiro','Préstamo','Devolución')
    and m->>'type' in ('Entrada','Salida') and jsonb_typeof(m->'amount')='number' and (m->>'amount')::numeric>0
    and not (m ?| array['refundAdjustmentId','refundPaymentMethod','refundReference','companyCashRequestId'])
    and ((not (m ?| array['cashCorrectionKind','cashCorrectionOf'])) or m->>'cashCorrectionKind'='replacement')
    and (select count(*)=1 from private.farmi_cash_shift_entries e join private.farmi_cash_shifts s on s.id=e.shift_id
         where s.owner_id=p_owner and e.kind='cash_movement' and e.source_id=p_id)
    and exists(select 1 from private.farmi_cash_shift_entries e join private.farmi_cash_shifts s on s.id=e.shift_id
         where s.owner_id=p_owner and s.closed_at is null and e.kind='cash_movement' and e.source_id=p_id
          and e.amount=(m->>'amount')::numeric * case when m->>'type'='Entrada' then 1 else -1 end)
  )
$$;
revoke all on function private.farmi_cash_correction_eligible(uuid,jsonb,text) from public,anon,authenticated;

create or replace function public.farmi_cash_movement_correction_scope()
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); meta jsonb; enabled boolean; rows jsonb; eligible jsonb;
begin
 meta:=private.farmi_current_erp_access();
 if actor is null or private.farmi_has_module(meta,array['finanzas']) is distinct from true then raise exception 'Cash movement permission required' using errcode='42501';end if;
 select c.enabled into enabled from private.farmi_cash_shift_control c where singleton;
 if enabled is distinct from true then return jsonb_build_object('enabled',false,'eligibleIds','[]'::jsonb);end if;
 perform private.farmi_cash_shift_lock(actor);
 select coalesce(state->'cashMovements','[]') into rows from public.erp_state where user_id=actor;
 select coalesce(jsonb_agg(e.source_id::numeric order by e.source_id::numeric),'[]'::jsonb) into eligible
 from private.farmi_cash_shift_entries e join private.farmi_cash_shifts s on s.id=e.shift_id
 where s.owner_id=actor and s.closed_at is null and e.kind='cash_movement' and e.source_id ~ '^[1-9][0-9]{0,15}$'
  and private.farmi_cash_correction_eligible(actor,coalesce(rows,'[]'),e.source_id);
 return jsonb_build_object('enabled',true,'eligibleIds',eligible);
end $$;
revoke all on function public.farmi_cash_movement_correction_scope() from public,anon,authenticated;
grant execute on function public.farmi_cash_movement_correction_scope() to authenticated;

-- BEFORE the original AFTER ledger projection, under the very same owner lock
-- as open/close. Even stale clients or a concurrent closure cannot post a
-- correction into the wrong shift. Only inspect new correction-related rows;
-- already-recorded history and non-correction movements are left untouched.
create or replace function private.farmi_guard_cash_shift_corrections()
returns trigger language plpgsql security definer set search_path='' as $$
declare prior jsonb:='[]'; nxt jsonb:=coalesce(new.state->'cashMovements','[]'); added jsonb; target text; original jsonb; reversal jsonb;
begin
 if tg_op='UPDATE' then prior:=coalesce(old.state->'cashMovements','[]');end if;
 if prior is not distinct from nxt or not exists(select 1 from private.farmi_cash_shift_control where singleton and enabled) then return new;end if;
 select coalesce(jsonb_agg(m),'[]') into added from jsonb_array_elements(nxt) m
 where not prior @> jsonb_build_array(m) and (m ?| array['cashCorrectionOf','cashCorrectionKind']);
 if jsonb_array_length(added)=0 then return new;end if;
 perform private.farmi_cash_shift_lock(new.user_id);
 for target in select distinct m->>'cashCorrectionOf' from jsonb_array_elements(added) m loop
  if auth.uid() is distinct from new.user_id or target is null or not private.farmi_cash_correction_eligible(new.user_id,prior,target) then
   raise exception 'Cash correction requires the original open shift' using errcode='42501';
  end if;
  if (select count(*) from jsonb_array_elements(added) m where m->>'cashCorrectionOf'=target)<>2
   or (select count(*) from jsonb_array_elements(added) m where m->>'cashCorrectionOf'=target and m->>'cashCorrectionKind'='reversal')<>1
   or (select count(*) from jsonb_array_elements(added) m where m->>'cashCorrectionOf'=target and m->>'cashCorrectionKind'='replacement')<>1 then
   raise exception 'Cash correction requires an exact reversal and replacement' using errcode='22023';
  end if;
  select m into original from jsonb_array_elements(prior) m where m->>'id'=target;
  select m into reversal from jsonb_array_elements(added) m where m->>'cashCorrectionOf'=target and m->>'cashCorrectionKind'='reversal';
  if not nxt @> jsonb_build_array(original) or reversal->'amount' is distinct from original->'amount'
   or reversal->'category' is distinct from original->'category'
   or reversal->>'type' is distinct from (case when original->>'type'='Entrada' then 'Salida' else 'Entrada' end) then
   raise exception 'Cash correction requires an exact reversal and replacement' using errcode='22023';
  end if;
 end loop;
 return new;
end $$;
revoke all on function private.farmi_guard_cash_shift_corrections() from public,anon,authenticated;
create trigger farmi_cash_shift_correction_guard before insert or update of state on public.erp_state for each row execute function private.farmi_guard_cash_shift_corrections();

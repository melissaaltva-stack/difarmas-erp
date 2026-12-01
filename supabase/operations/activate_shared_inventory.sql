-- Explicit cutover ONLY after the shared inventory is initialized and all clients
-- are using the shared RPC. Do not include this in automatic production migrations.
-- Legacy direct access bypasses module checks and returns outdated stock.
do $$ begin
 if not exists(select 1 from private.farmi_shared_inventory where singleton)
 then raise exception 'Initialize shared inventory before cutting over'; end if;
end $$;
revoke all on table public.erp_state from public,anon,authenticated;
-- Definer RPCs retain their owner privileges. Legacy data and service-role
-- access remain unchanged. A rollback requires a reviewed reconciliation.

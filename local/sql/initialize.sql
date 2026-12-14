-- Empty inventory exclusively for a new local pilot.
insert into private.farmi_shared_inventory(singleton,state)
values (true,'{"products":[],"inventoryMovements":[],"inventoryLots":[],"lotKardex":[],"inventoryTransfers":[],"fefoProductIds":[]}'::jsonb)
on conflict (singleton) do nothing;

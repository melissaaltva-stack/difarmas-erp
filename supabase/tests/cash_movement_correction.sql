-- Disposable test only: exercise the installed cash guard without touching
-- an account, a live ERP row, or changing the append-only SQL contract.
begin;
create temporary table fixture_cash_correction(state jsonb not null);
create trigger fixture_guard_cash before insert or update of state on fixture_cash_correction for each row execute function private.farmi_guard_cash();
do $$
declare old_move jsonb:='{"id":71,"type":"Entrada","description":"Ficticio","category":"Aporte","amount":100.25,"date":"2026-12-29T15:00:00Z"}';
 reverse_move jsonb:='{"id":72,"type":"Salida","description":"Reversion ficticia","category":"Aporte","amount":100.25,"date":"2026-12-29T16:00:00Z","cashCorrectionOf":71,"cashCorrectionKind":"reversal"}';
 replacement jsonb:='{"id":73,"type":"Entrada","description":"Corregido ficticio","category":"Aporte","amount":99.50,"date":"2026-12-29T16:00:00Z","cashCorrectionOf":71,"cashCorrectionKind":"replacement"}';
 closure jsonb:='{"id":81,"date":"2026-12-29T20:00:00Z","opening":50,"cashSales":0,"collections":0,"expenses":0,"supplierPayments":0,"purchasesCash":0,"expected":149.50,"counted":149.50,"difference":0,"note":"Ficticio"}';
 saved jsonb;
begin
 insert into fixture_cash_correction values(jsonb_build_object('cashMovements',jsonb_build_array(old_move),'cashOpenings',jsonb_build_array(jsonb_build_object('date','2026-12-29','amount',50))));
 update fixture_cash_correction set state=jsonb_set(state,'{cashMovements}',jsonb_build_array(replacement,reverse_move,old_move));
 update fixture_cash_correction set state=state||jsonb_build_object('cashClosures',jsonb_build_array(closure));
 select state into saved from fixture_cash_correction;
 if saved->'cashClosures'<>jsonb_build_array(closure) or not saved->'cashMovements' @> jsonb_build_array(old_move,reverse_move,replacement) then raise exception 'Correction did not reconcile';end if;
 begin
  update fixture_cash_correction set state=jsonb_set(state,'{cashMovements}',jsonb_build_array(old_move||'{"amount":99.50}',reverse_move,replacement));
  raise exception 'Original movement rewrite was accepted';
 exception when insufficient_privilege then null; end;
 if (select state from fixture_cash_correction) is distinct from saved then raise exception 'Failed rewrite changed state';end if;
end $$;
rollback;

do $test$
declare a uuid:='a6500000-0000-4000-8000-000000000065';b uuid:='a6500000-0000-4000-8000-000000000066';d text:=repeat('cc',32);other text:=repeat('cd',32);h text:='scrypt-v1$'||repeat('a',32)||'$'||repeat('b',128);rev text:=repeat('a',64);p bigint;r jsonb;
begin
 begin
 insert into auth.users(id,email,raw_app_meta_data) values(a,'native-debt-history@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}'),(b,'native-debt-history-other@users.farmi.invalid','{"farmi_active":true,"farmi_role":"Administrador"}');
 insert into farmi_native_auth.credentials(user_id,password_hash) values(a,h),(b,h);
 insert into private.farmi_native_debt_trial_payments(owner_id,kind,account_id,operation_id,source_revision,request_revision,amount,method,reference,balance_before,balance_after)
 select a,'receivable',1,gen_random_uuid(),rev,rev,1,'Efectivo','FICTICIO',52-i,51-i from generate_series(1,51) i order by i;
 insert into private.farmi_native_debt_trial_payments(owner_id,kind,account_id,operation_id,source_revision,request_revision,amount,method,reference,balance_before,balance_after)
 values(a,'payable',1,gen_random_uuid(),rev,rev,5,'Transferencia','PRUEBA',10,5);
 execute 'set local role farmi_native_auth_gateway';perform farmi_native_auth.issue_session(a,h,d);perform farmi_native_auth.issue_session(b,h,other);
 if farmi_native_auth.debt_trial_history(repeat('00',32),'receivable',1,0,null) is not null then raise exception 'Anonymous history accepted';end if;
 r:=farmi_native_auth.debt_trial_history(d,'receivable',1,0,null);
 if r->'total' is distinct from '51'::jsonb or r->'simulatedPaid' is distinct from '51'::jsonb or jsonb_array_length(r->'records')<>50 or r->'writesEnabled' is distinct from 'false'::jsonb then raise exception 'History page mismatch';end if;
 p:=(r#>>'{records,0,id}')::bigint;
 if r#>'{records,0,balanceAfter}' is distinct from '0'::jsonb then raise exception 'History order mismatch';end if;
 r:=farmi_native_auth.debt_trial_history(d,'receivable',1,50,null);
 if jsonb_array_length(r->'records')<>1 or r#>'{records,0,balanceBefore}' is distinct from '51'::jsonb then raise exception 'History second page mismatch';end if;
 r:=farmi_native_auth.debt_trial_history(d,'receivable',1,0,p);
 if r#>'{payment,id}' is distinct from to_jsonb(p) then raise exception 'History detail mismatch';end if;
 if farmi_native_auth.debt_trial_history(other,'receivable',1,0,p) is distinct from '{"missing":true}'::jsonb or farmi_native_auth.debt_trial_history(d,'payable',1,0,p) is distinct from '{"missing":true}'::jsonb then raise exception 'History isolation mismatch';end if;
 r:=farmi_native_auth.debt_trial_history(other,'receivable',1,0,null);
 if r->'total' is distinct from '0'::jsonb then raise exception 'History list isolation mismatch';end if;
 r:=farmi_native_auth.debt_trial_history(d,'payable',1,0,null);
 if r->'total' is distinct from '1'::jsonb or r->'simulatedPaid' is distinct from '5'::jsonb then raise exception 'History kinds crossed';end if;
 execute 'reset role';raise exception using errcode='P7777',message='Rollback history fixtures';
 exception when sqlstate 'P7777' then null;
 end;
 if exists(select 1 from auth.users where id in(a,b)) or exists(select 1 from private.farmi_native_debt_trial_payments where owner_id=a) then raise exception 'History fixture persisted';end if;
end $test$;

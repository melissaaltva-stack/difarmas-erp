create table private.farmi_web_challenge_receipts (
 token_hash text primary key check(token_hash ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default now()
);
alter table private.farmi_web_challenge_receipts enable row level security;
revoke all on private.farmi_web_challenge_receipts from public,anon,authenticated,service_role;
revoke execute on function public.farmi_web_request_submit(uuid,text,text,text,jsonb,boolean),public.farmi_web_request_submit_delivery(uuid,text,text,text,jsonb,boolean,uuid) from public,anon,authenticated,service_role;
create function public.farmi_web_verified_submit(p_token_hash text,p_key uuid,p_name text,p_phone text,p_delivery text,p_items jsonb,p_consent boolean,p_zone_id uuid) returns jsonb language plpgsql security definer set search_path='' set statement_timeout='5s' as $$
begin
 if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'Verificación inválida' using errcode='22023';end if;
 perform pg_advisory_xact_lock(823041,3);
 delete from private.farmi_web_challenge_receipts where created_at<now()-interval '1 day';
 insert into private.farmi_web_challenge_receipts(token_hash) values(p_token_hash) on conflict do nothing;
 if not found then raise exception 'Verificación ya utilizada' using errcode='22023';end if;
 return public.farmi_web_request_submit_delivery(p_key,p_name,p_phone,p_delivery,p_items,p_consent,p_zone_id);
end $$;
revoke all on function public.farmi_web_verified_submit(text,uuid,text,text,text,jsonb,boolean,uuid) from public,anon,authenticated,service_role;
grant execute on function public.farmi_web_verified_submit(text,uuid,text,text,text,jsonb,boolean,uuid) to service_role;

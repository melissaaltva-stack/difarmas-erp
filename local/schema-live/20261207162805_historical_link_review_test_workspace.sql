create table if not exists private.farmi_historical_link_reviews(
 source_code text primary key references private.farmi_historical_product_links(source_code),
 candidate_id text not null,
 candidate_name text not null,
 candidate_unit text not null,
 note text not null check(length(trim(note)) between 5 and 500),
 reviewed_by uuid not null,
 reviewed_at timestamptz not null default now(),
 disposition text not null check(disposition in ('Propuesta','Confirmada'))
);
alter table private.farmi_historical_link_reviews enable row level security;
revoke all on private.farmi_historical_link_reviews from public,anon,authenticated;
create unique index if not exists farmi_historical_link_unique_inventory on private.farmi_historical_product_links(inventory_product_id) where inventory_product_id is not null;
create or replace function public.farmi_historical_link_review_data()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare answer jsonb;
begin
 if auth.uid() is null or (private.farmi_current_erp_access()->>'farmi_role') is distinct from 'Administrador' then raise exception 'Solo administradores activos' using errcode='42501';end if;
 with pending as (select l.source_code,l.product_name,l.unit,l.match_status,r.candidate_id,r.candidate_name,r.candidate_unit,r.note,r.reviewed_at from private.farmi_historical_product_links l left join private.farmi_historical_link_reviews r using(source_code) where l.inventory_product_id is null),
 catalog as (select p->>'id' id,p->>'name' name,p->>'code' code,p->>'presentation' presentation,p->>'laboratory' laboratory,coalesce(p->>'unitInventoryEnabled','false')='true' multiunit,p->>'baseUnitName' base_unit,p->>'fractionParentId' fraction_parent,exists(select 1 from private.farmi_historical_product_links l where l.inventory_product_id=p->>'id') linked from private.farmi_shared_inventory i cross join lateral jsonb_array_elements(i.state->'products') p where i.singleton and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','')<>'Servicio')
 select jsonb_build_object('pending',(select coalesce(jsonb_agg(to_jsonb(pending) order by product_name,source_code),'[]'::jsonb) from pending),'catalog',(select coalesce(jsonb_agg(to_jsonb(catalog) order by name,id),'[]'::jsonb) from catalog)) into answer;
 return answer;
end; $$;
create or replace function public.farmi_review_historical_link(p_source text,p_candidate text,p_expected_name text,p_expected_unit text,p_note text,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare origin private.farmi_historical_product_links%rowtype; product jsonb; compatible boolean;
begin
 if auth.uid() is null or (private.farmi_current_erp_access()->>'farmi_role') is distinct from 'Administrador' then raise exception 'Solo administradores activos' using errcode='42501';end if;
 if p_source is null or p_candidate is null or p_confirm is null or p_note is null or length(trim(p_note)) not between 5 and 500 then raise exception 'Indica el producto y el motivo de revisión' using errcode='22023';end if;
 lock table private.farmi_historical_product_links in share row exclusive mode;
 select * into origin from private.farmi_historical_product_links where source_code=p_source for update;
 if not found or origin.inventory_product_id is not null then raise exception 'Registro ya conciliado o inexistente; actualiza la lista' using errcode='40001';end if;
 select p into product from private.farmi_shared_inventory i cross join lateral jsonb_array_elements(i.state->'products') p where i.singleton and p->>'id'=p_candidate and coalesce(p->>'archivedAt','')='' and coalesce(p->>'itemType','')<>'Servicio';
 if product is null or product->>'name' is distinct from p_expected_name or product->>'presentation' is distinct from p_expected_unit then raise exception 'El producto cambió o no está disponible; actualiza la lista' using errcode='40001';end if;
 if exists(select 1 from private.farmi_historical_product_links where inventory_product_id=p_candidate) then raise exception 'Este producto ya tiene una vinculación; no se duplicará la demanda' using errcode='23505';end if;
 compatible:=regexp_replace(regexp_replace(upper(trim(origin.product_name)),'\s+',' ','g'),'\s*([+-])\s*','\1','g')=regexp_replace(regexp_replace(upper(trim(product->>'name')),'\s+',' ','g'),'\s*([+-])\s*','\1','g')
 and upper(trim(origin.unit))=upper(trim(product->>'presentation'))
 and (coalesce(product->>'unitInventoryEnabled','false')<>'true' or upper(trim(coalesce(product->>'baseUnitName','')))=upper(trim(origin.unit)))
 and coalesce(product->>'fractionParentId','')='';
 if p_confirm and compatible is distinct from true then raise exception 'Solo se confirma nombre y unidad compatibles; guarda una propuesta para revisar equivalencias' using errcode='22023';end if;
 insert into private.farmi_historical_link_reviews(source_code,candidate_id,candidate_name,candidate_unit,note,reviewed_by,reviewed_at,disposition)
 values(p_source,p_candidate,product->>'name',product->>'presentation',trim(p_note),auth.uid(),now(),case when p_confirm then 'Confirmada' else 'Propuesta' end)
 on conflict(source_code) do update set candidate_id=excluded.candidate_id,candidate_name=excluded.candidate_name,candidate_unit=excluded.candidate_unit,note=excluded.note,reviewed_by=excluded.reviewed_by,reviewed_at=excluded.reviewed_at,disposition=excluded.disposition;
 if p_confirm then update private.farmi_historical_product_links set inventory_product_id=p_candidate,match_status='Coincidencia exacta' where source_code=p_source;end if;
 return jsonb_build_object('confirmed',p_confirm,'source_code',p_source,'candidate_id',p_candidate);
end; $$;
revoke all on function public.farmi_historical_link_review_data() from public,anon,authenticated;
revoke all on function public.farmi_review_historical_link(text,text,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.farmi_historical_link_review_data() to authenticated;
grant execute on function public.farmi_review_historical_link(text,text,text,text,text,boolean) to authenticated;

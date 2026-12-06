create function public.farmi_portal_available() returns boolean language sql stable security definer set search_path='' as $$select coalesce((select customer_portal_enabled from private.farmi_store_settings where singleton),false)$$;
create function public.farmi_portal_admin_enable(p_enabled boolean) returns boolean language plpgsql security definer set search_path='' as $$
begin perform private.farmi_require_store_admin();if p_enabled is null then raise exception 'Configuración inválida' using errcode='22023';end if;update private.farmi_store_settings set customer_portal_enabled=p_enabled where singleton;return p_enabled;end $$;
revoke all on function public.farmi_portal_available(),public.farmi_portal_admin_enable(boolean) from public,anon,authenticated,service_role;
grant execute on function public.farmi_portal_available() to anon,authenticated;
grant execute on function public.farmi_portal_admin_enable(boolean) to authenticated;
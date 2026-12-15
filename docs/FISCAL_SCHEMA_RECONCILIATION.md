# Conciliación de esquema fiscal — Farmi Testing

Fecha: 14 diciembre 2026. Base: 2200df3f8cd27e6f6acfa772eff4b130eb378b7b. Fuente: historial de migraciones de Farmi-testing (solo lectura), árbol del repositorio y workflow database-security. No se extrajeron datos comerciales ni se ejecutaron migraciones. Comparación de identificadores y nombres, no equivalencia de contenido ni paridad funcional total.

## Resultado

- 99 migraciones registradas en Testing; 44 rutas de migración referenciadas en el workflow.
- 8 coincidencias de versión; 33 por nombre con distinta versión; 1 alias candidato; 1 fixture de consolidación; 56 pendientes (34 con ruta por nombre en repositorio, 22 sin ruta por nombre). Una ruta en repositorio no implica ejecución en CI ni ausencia de una implementación equivalente en otra ruta.
- CI 49307546555 aprobado, job 151715984401, incluyendo consolidación FEFO y restauración sintética. Build 49307546568 aprobado. No acredita restauración real ni paridad completa.

## Prioridad de revisión

1. Transacciones comerciales: transporte delta de productos, compras, optimizaciones de commit y POS, catálogo compacto, permisos de erp_state. Comparar definiciones, dependencias y grants; probar en PostgreSQL desechable antes de cualquier intervención.
2. Respaldo: historial de copias privadas y exportaciones verificadas actual e histórica, compatibilidad del manifiesto y recuperación real independiente.
3. Historial comercial y portal: comprobar lecturas y vínculos de ventas sin copiar información comercial. Datasets históricos de Testing excluidos de cualquier reproducción automática.
4. No incorporar migraciones en bloque ni activar fiscal. Conservar evidencia de cada equivalencia, divergencia y prueba.

## Huellas de funciones de Testing (solo metadatos)

| Función | MD5 de definición |
| --- | --- |
| private.farmi_validate_fefo | c1d5296a52bcd07a2d86ce11a4ff345f |
| private.farmi_validate_order_transfer | 45c3abf9441135c9e2cbf22dac4ed281 |
| public.farmi_next_invoice_number | 5b33e092a2d4a451e87ce78cd6a96320 |
| public.farmi_shared_inventory_commit | a25d5b5f94e9a103e8afd8e8910a02ea |
| public.farmi_shared_inventory_read | 5e8f0ae5b6cbc1ba1b9fa278c5840d6f |

Las huellas se usarán como referencia, no certifican equivalencia CI. Las funciones de runtime fiscal consultadas no aparecen en Testing.

## Inventario completo

| Versión Testing | Nombre | Correspondencia preliminar | Ruta candidata |
| --- | --- | --- | --- |
| 20261201154448 | erp_state_fail_closed | Nombre | supabase/migrations/20261201000100_erp_state_fail_closed.sql |
| 20261201154452 | admin_management_lock | Nombre | supabase/migrations/20261201000200_admin_management_lock.sql |
| 20261201154454 | account_workspaces | Nombre | supabase/migrations/20261201000300_account_workspaces.sql |
| 20261201154500 | global_invoice_registry | Nombre | supabase/migrations/20261201000400_global_invoice_registry.sql |
| 20261201155548 | hr_shared_records_rls | Nombre | supabase/migrations/20261116090000_hr_shared_records_rls.sql |
| 20261201160848 | shared_inventory_pilot | Alias candidato | supabase/migrations/20261201000500_shared_inventory.sql |
| 20261201161604 | shared_pos_defaults | Nombre | supabase/migrations/20261201000600_shared_pos_defaults.sql |
| 20261201163409 | company_invoice_numbers | Nombre | supabase/migrations/20261201000700_company_invoice_numbers.sql |
| 20261201165108 | invoice_operation_integrity | Nombre | supabase/migrations/20261201000800_invoice_operation_integrity.sql |
| 20261201165837 | return_integrity | Nombre | supabase/migrations/20261201000900_return_integrity.sql |
| 20261201173203 | refund_financial_integrity | Nombre | supabase/migrations/20261201001000_refund_financial_integrity.sql |
| 20261201192014 | settlement_integrity | Nombre | supabase/migrations/20261201001100_settlement_integrity.sql |
| 20261201193149 | purchase_integrity | Nombre | supabase/migrations/20261201001200_purchase_integrity.sql |
| 20261201193937 | supplier_return_integrity | Nombre | supabase/migrations/20261201001300_supplier_return_integrity.sql |
| 20261201194824 | fefo_integrity | Nombre | supabase/migrations/20261201001400_fefo_integrity.sql |
| 20261201200312 | fraction_integrity | Nombre | supabase/migrations/20261201001500_fraction_integrity.sql |
| 20261201201614 | order_transfer_integrity | Nombre | supabase/migrations/20261201001600_order_transfer_integrity.sql |
| 20261201210303 | accounting_integrity | Versión | supabase/migrations/20261201210303_accounting_integrity.sql |
| 20261201212003 | cash_integrity | Versión | supabase/migrations/20261201212003_cash_integrity.sql |
| 20261201214636 | return_line_integrity | Nombre | supabase/migrations/20261201214500_return_line_integrity.sql |
| 20261201215337 | return_tax_integrity | Nombre | supabase/migrations/20261201215000_return_tax_integrity.sql |
| 20261201220202 | return_refund_obligations | Nombre | supabase/migrations/20261201220000_return_refund_obligations.sql |
| 20261201220856 | refund_payment_integrity | Nombre | supabase/migrations/20261201220500_refund_payment_integrity.sql |
| 20261201222427 | company_summary | Nombre | supabase/migrations/20261201221500_company_summary.sql |
| 20261201225419 | commercial_audit | Nombre | supabase/migrations/20261201223000_commercial_audit.sql |
| 20261201234107 | company_collections | Nombre | supabase/migrations/20261201225000_company_collections.sql |
| 20261202035312 | company_supplier_payments | Nombre | supabase/migrations/20261201234000_company_supplier_payments.sql |
| 20261202035851 | company_refunds | Nombre | supabase/migrations/20261202020500_company_refunds.sql |
| 20261202040553 | company_cash_collections | Nombre | supabase/migrations/20261202040000_company_cash_collections.sql |
| 20261202043005 | company_cash_report | Nombre | supabase/migrations/20261202041500_company_cash_report.sql |
| 20261202044219 | company_accounting_report | Nombre | supabase/migrations/20261202043000_company_accounting_report.sql |
| 20261202120150 | fiscal_authorization_controls | Nombre | supabase/migrations/20261202044500_fiscal_authorization_controls.sql |
| 20261202123348 | live_hr_workspace_access | Nombre | supabase/migrations/20261202123000_live_hr_workspace_access.sql |
| 20261202124210 | master_record_integrity | Nombre | supabase/migrations/20261202124500_master_record_integrity.sql |
| 20261202124909 | sale_pricing_integrity | Nombre | supabase/migrations/20261202130000_sale_pricing_integrity.sql |
| 20261203171601 | allow_short_expiry_in_new_purchases | Pendiente | supabase/migrations/20261203171601_allow_short_expiry_in_new_purchases.sql |
| 20261203205048 | product_delta_save | Pendiente | Sin ruta por nombre |
| 20261204003742 | product_field_delta_save | Pendiente | Sin ruta por nombre |
| 20261204205813 | reduce_redundant_product_save_validation | Pendiente | Sin ruta por nombre |
| 20261204225348 | optimize_purchase_catalog_validation | Pendiente | Sin ruta por nombre |
| 20261204230115 | extend_shared_commit_timeout_bounded | Pendiente | Sin ruta por nombre |
| 20261205144417 | purchase_product_delta_transport | Pendiente | Sin ruta por nombre |
| 20261205144745 | shared_catalog_delta_transport | Pendiente | Sin ruta por nombre |
| 20261205145657 | optimize_catalog_integrity_antijoins | Pendiente | Sin ruta por nombre |
| 20261205234033 | align_product_rpc_timeout_with_shared_commit | Pendiente | Sin ruta por nombre |
| 20261206042508 | optimize_invoice_commit_work_mem | Pendiente | supabase/migrations/20261206042508_optimize_invoice_commit_work_mem.sql |
| 20261206155624 | farmi_private_logical_backups | Pendiente | supabase/migrations/20261206155624_farmi_private_logical_backups.sql |
| 20261206164611 | farmi_operations_audit_detail | Pendiente | supabase/migrations/20261206164611_farmi_operations_audit_detail.sql |
| 20261206165748 | farmi_store_publication | Versión | supabase/migrations/20261206165748_farmi_store_publication.sql |
| 20261206224202 | farmi_store_product_photos | Versión | supabase/migrations/20261206224202_farmi_store_product_photos.sql |
| 20261206225607 | farmi_web_order_requests | Pendiente | supabase/migrations/20261206225607_farmi_web_order_requests.sql |
| 20261206230105 | farmi_web_intake_and_tracking | Pendiente | supabase/migrations/20261206230105_farmi_web_intake_and_tracking.sql |
| 20261206230620 | farmi_web_logistics | Pendiente | supabase/migrations/20261206230620_farmi_web_logistics.sql |
| 20261206231440 | farmi_web_commercial_summary | Pendiente | supabase/migrations/20261206231440_farmi_web_commercial_summary.sql |
| 20261206231911 | farmi_web_order_draft_handoff | Pendiente | supabase/migrations/20261206231911_farmi_web_order_draft_handoff.sql |
| 20261206232352 | farmi_web_order_invoice_link | Pendiente | supabase/migrations/20261206232352_farmi_web_order_invoice_link.sql |
| 20261206232839 | farmi_store_wholesale_offers | Versión | supabase/migrations/20261206232839_farmi_store_wholesale_offers.sql |
| 20261206233310 | farmi_customer_portal_foundation | Pendiente | supabase/migrations/20261206233310_farmi_customer_portal_foundation.sql |
| 20261206234401 | farmi_customer_portal_controls | Pendiente | supabase/migrations/20261206234401_farmi_customer_portal_controls.sql |
| 20261207000106 | farmi_store_promotion_offers | Versión | supabase/migrations/20261207000106_farmi_store_promotion_offers.sql |
| 20261207001834 | farmi_store_notification_summary | Pendiente | supabase/migrations/20261207001834_farmi_store_notification_summary.sql |
| 20261207002552 | farmi_delivery_zones | Pendiente | supabase/migrations/20261207002552_farmi_delivery_zones.sql |
| 20261207004604 | farmi_web_commerce_report | Pendiente | supabase/migrations/20261207004604_farmi_web_commerce_report.sql |
| 20261207011824 | farmi_web_opportunities | Pendiente | supabase/migrations/20261207011824_farmi_web_opportunities.sql |
| 20261207012340 | farmi_verified_web_submission | Pendiente | supabase/migrations/20261207012340_farmi_verified_web_submission.sql |
| 20261207014016 | farmi_web_manual_payments | Pendiente | supabase/migrations/20261207014016_farmi_web_manual_payments.sql |
| 20261207021517 | farmi_store_sanitary_review | Versión | supabase/migrations/20261207021517_farmi_store_sanitary_review.sql |
| 20261207023323 | farmi_store_sanitary_history_admin | Pendiente | supabase/migrations/20261207023323_farmi_store_sanitary_history_admin.sql |
| 20261207142057 | farmi_manual_store_publication | Nombre | supabase/migrations/20261207082000_farmi_manual_store_publication.sql |
| 20261207152220 | historical_sales_test_dataset | Pendiente | Sin ruta por nombre |
| 20261207153430 | historical_sales_product_details_test | Pendiente | Sin ruta por nombre |
| 20261207155032 | historical_product_links_test | Pendiente | Sin ruta por nombre |
| 20261207160007 | historical_demand_simulation_test | Pendiente | Sin ruta por nombre |
| 20261207162805 | historical_link_review_test_workspace | Pendiente | Sin ruta por nombre |
| 20261207163309 | historical_financial_report_test | Pendiente | Sin ruta por nombre |
| 20261207214134 | optimize_sale_catalog_metadata_join | Pendiente | supabase/migrations/20261207214134_optimize_sale_catalog_metadata_join.sql |
| 20261207215113 | optimize_pos_catalog_validation_scans | Pendiente | supabase/migrations/20261207215113_optimize_pos_catalog_validation_scans.sql |
| 20261207220412 | pos_sale_delta_transaction_v2 | Versión | supabase/migrations/20261207220412_pos_sale_delta_transaction_v2.sql |
| 20261207221511 | separate_catalog_image_assets | Pendiente | supabase/migrations/20261207221511_separate_catalog_image_assets.sql |
| 20261207222201 | avoid_expanding_catalog_images_during_commercial_writes | Pendiente | supabase/migrations/20261207222201_avoid_expanding_catalog_images_during_commercial_writes.sql |
| 20261207232332 | compact_product_delta_writes | Pendiente | supabase/migrations/20261207232332_compact_product_delta_writes.sql |
| 20261207233153 | compact_catalog_reads_and_authorized_image_lookup | Pendiente | supabase/migrations/20261207233153_compact_catalog_reads_and_authorized_image_lookup.sql |
| 20261207233747 | pos_history_server_pagination | Pendiente | supabase/migrations/20261207233747_pos_history_server_pagination.sql |
| 20261207234153 | purchase_and_inventory_history_pagination | Pendiente | supabase/migrations/20261207234153_purchase_and_inventory_history_pagination.sql |
| 20261207234921 | inventory_movement_row_projection | Pendiente | supabase/migrations/20261207234921_inventory_movement_row_projection.sql |
| 20261207235156 | sales_history_row_projection | Pendiente | supabase/migrations/20261207235156_sales_history_row_projection.sql |
| 20261207235618 | purchase_and_cost_history_row_projections | Pendiente | supabase/migrations/20261207235618_purchase_and_cost_history_row_projections.sql |
| 20261207235758 | fix_operational_history_projection_aliases | Pendiente | supabase/migrations/20261207235758_fix_operational_history_projection_aliases.sql |
| 20261208000018 | financial_history_row_projection | Pendiente | supabase/migrations/20261208000018_financial_history_row_projection.sql |
| 20261208000404 | accounting_history_row_projection | Pendiente | supabase/migrations/20261208000404_accounting_history_row_projection.sql |
| 20261208143625 | testing_history_optimization | Pendiente | supabase/experimental/activate_testing_history_optimization.sql |
| 20261208144126 | testing_adaptive_history_bootstrap | Pendiente | Sin ruta por nombre |
| 20261208145005 | testing_verified_logo_cache | Pendiente | Sin ruta por nombre |
| 20261208151701 | testing_verified_catalog_cache | Pendiente | Sin ruta por nombre |
| 20261208152133 | testing_catalog_cold_transport | Pendiente | Sin ruta por nombre |
| 20261212144354 | restore_authenticated_erp_state_grants | Pendiente | Sin ruta por nombre |
| 20261212172334 | consolidate_pending_orders_into_one_invoice | Fixture CI | supabase/tests/testing_consolidated_orders_baseline.sql |
| 20261213202546 | testing_verified_backup_export | Pendiente | Sin ruta por nombre |
| 20261213204542 | testing_current_verified_backup_export | Pendiente | Sin ruta por nombre |

## Fase 56 — límites de acceso comercial y respaldos (14 diciembre 2026)

- Base bf7231ef3bdbbc5d2a55f563ac3915aaef54b996; rama feat/qa-farmi-81-revalidation. Testing solo lectura: 18 funciones inspeccionadas, ninguna ejecutable por anon; 8 tablas con RLS, 7 privadas sin SELECT/INSERT/UPDATE/DELETE autenticado; erp_state permite SELECT/INSERT/UPDATE autenticado bajo políticas de titularidad, actividad y rol (Solo lectura excluido de escritura), sin DELETE. Los cinco RPC públicos de respaldo consultados incluyen llamada al guard de administrador (comprobación textual, no prueba de ejecución). Los deltas de catálogo, compra y producto compartido referencian el commit público; delta POS usa otra ruta cubierta por wrapper propio. Testing concede EXECUTE a service_role en commit compartido y delta POS; candidato fiscal lo revoca y conserva authenticated. Se añade aserción de límites para ambos RPC y las dos exportaciones verificadas; no se cambia ningún grant real. Pendiente identificar dependencias legítimas de service_role y reproducir deltas de catálogo/compra en CI antes de habilitar fiscal. No se acredita paridad ni recuperación real. Producción y Testing sin intervención directa. Nuevo CI pendiente.

---

## Fase 57 — rutas optimizadas comerciales con control fiscal (14 diciembre 2026)

- Base 204cf9e73aafcfc572b642cedc50aa8d852fc92f; rama feat/qa-farmi-81-revalidation. Build 49308578221 y seguridad 49308578213 aprobados; navegador 49308577784 en ejecución al consultar. Se revisan definiciones de Testing por lectura de metadatos: catálogo, compra y producto compartido delegan al commit público; delta POS conserva su wrapper. Cliente src/services/remoteErpState.ts usa Supabase con publishable key y sesión; api/admin-users.ts y api/store-catalog.ts usan credencial de servicio, sin referencia directa a RPC comerciales revisados en esos archivos; no se descarta dependencia indirecta/externa. Se incorporan cinco definiciones de esquema de Testing (huellas MD5 documentadas en fixture), únicamente en savepoint de CI, con permisos autenticados del fixture y rollback. Escenario: venta estándar por delta de catálogo, vínculo fiscal, rechazo de edición de venta vinculada, delta de producto y rechazo de revisión antigua, compra válida y rechazo de campo ventas, preservación de registros y siguiente número fiscal. Nuevo CI pendiente. No se reproduce aún toda la optimización de imágenes ni equivalencia de grants de Testing. Pendiente respaldo real independiente y resto de migraciones. Sin modificaciones de bases reales ni activación fiscal.

---

## Fase 68 — imágenes compactas y respaldo fiscal V2 (15 diciembre 2026)

- Consulta de metadatos de Testing, sin datos de imágenes: tabla privada farmi_catalog_image_assets con RLS habilitada y sin CRUD para anon, authenticated ni service_role. 1754 productos, 255 referencias compactas actuales, 0 referencias sin fila asociada, 257 filas de activos. La coincidencia de referencia no acredita integridad del contenido ni recuperación física.
- Huellas MD5 de definiciones: private.farmi_expand_inventory_images 742b4d33423a26e82ec9452101435a40; private.farmi_pack_catalog_images 68346ba5dc9f4c0e5d0220cf236f8ef9; private.farmi_resolve_product_image 32f9bc3f56564565688d12ae31548626; public.farmi_catalog_image_read 626ed42c73504ff8230bf5cd1d0bef7c; public.farmi_shared_inventory_read_compact 29684395c990ff106db44d11cda83cdf. Helpers privados sin EXECUTE de los tres roles; dos lecturas públicas sin anon, con authenticated y service_role. No se resuelve aún la necesidad de service_role.
- 4ece198 extrae helpers y dos RPC de lectura de las migraciones 20261207221511 y 20261207233153, aislados en savepoint de CI, sin reemplazar commit fiscal, escritor V2 ni wrapper de exportación. Prueba empaquetado/expansión, referencia de producto ajeno, autorización, cuenta inactiva, respaldo V2 almacenado y exportación directa con imágenes expandidas, hash y preservación de registros fiscales. 6c9e6c4 integra CI. No reproduce toda la migración ni demuestra equivalencia exacta de grants, optimización de escritura o recuperación completa de activos externos. Nuevo CI pendiente.

## Fase 69 — escritura comercial con imágenes compactas (15 diciembre 2026)

- Fase 68: build 49579908716 y seguridad 49579908707 (job 152668132502) completados success; navegador 49579908590 en ejecución al consultar. La prueba de imágenes V2 se aprobó dentro del workflow completo de seguridad.
- b7f7e9e amplía el fixture de rutas optimizadas: instala los auxiliares de imágenes en el savepoint, incorpora exclusivamente la normalización de productos de la migración 20261207221511 al commit prefiscal existente mediante anclaje único y conserva las validaciones fiscales y comerciales. Prueba venta estándar con imagen compacta, rechazo de cambiar imagen durante venta sin consumir número ni dejar activo, actualización autorizada de imagen, denegación de referencia histórica, compra y conservación de imagen vigente. Nuevo CI 49580354567 en ejecución; no se presume éxito. No es migración ni reemplazo integral del esquema de Testing; pendiente comparar el resto de optimizaciones, rutas POS y grants de service_role. 

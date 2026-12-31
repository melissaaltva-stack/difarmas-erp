// Synthetic-only fixture for two PGlite instances. Never connects to Supabase.
export const ADMIN='11111111-1111-4111-8111-111111111111',SELLER='22222222-2222-4222-8222-222222222222';
export const SHIFT='c1111111-1111-4111-8111-111111111111';
export async function claims(db,id){await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id})])}
export async function seedIdentities(db,credentialMarker='SYNTHETIC-TARGET-PASSWORD'){
 await db.query("update auth.users set raw_app_meta_data=jsonb_build_object('farmi_role',case when id=$1 then 'Administrador' else 'Ventas' end,'farmi_active',true,'farmi_permissions',case when id=$1 then '[]'::jsonb else '[\"ventas\"]'::jsonb end),raw_user_meta_data=jsonb_build_object('username',case when id=$1 then 'fixture-admin' else 'fixture-seller' end,'full_name','Synthetic account'),encrypted_password=$2",[ADMIN,credentialMarker]);
 await claims(db,ADMIN);
}
export async function q(db,sql,params=[]){return (await db.query(sql,params)).rows[0]?.result}
export async function seedOperations(db){
 await db.query("insert into public.erp_state(user_id,state) values($1,'{\"sales\":[],\"settings\":{\"documentNumbering\":{\"factura\":{\"prefix\":\"FAC-\",\"nextNumber\":1}}}}'::jsonb)",[ADMIN]);
 await db.exec(`DO $fixture$
 DECLARE r jsonb;c jsonb;p jsonb;s jsonb;m jsonb;stamp timestamptz:=clock_timestamp();
 BEGIN
 r:=public.farmi_shared_inventory_read();
 p:='{"id":99730239,"code":"AUDIT-SHIFT","name":"Synthetic shift product","stock":4,"cost":10,"retail":20,"wholesale":15,"taxEnabled":true,"taxRate":15,"priceIncludesTax":false,"imageUrl":"data:image/png;base64,AAAA"}';
 PERFORM public.farmi_shared_inventory_commit((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,jsonb_build_object('products',jsonb_build_array(p)));
 r:=public.farmi_shared_inventory_read();c:=public.farmi_next_invoice_number('pos');
 PERFORM public.farmi_open_cash_shift('${SHIFT}',100);
 s:=jsonb_build_object('id',997302391,'type','minorista','posPricingVersion',1,'invoiceNumber',c->>'number','date',stamp,'payment','Efectivo','total',20.7,'cost',10,'profit',8,'taxTotal',2.7,'discountTotal',2,'cashShiftId','${SHIFT}','items',jsonb_build_array(jsonb_build_object('productId',99730239,'qty',1,'baseUnitsPerSale',1,'baseUnitPrice',20,'unitPrice',18,'unitCost',10,'revenue',18,'cost',10,'profit',8,'discountPercent',10,'discountAmount',2,'taxPercent',15,'taxAmount',2.7,'lineTotal',20.7)));
 m:=jsonb_build_object('id',997302392,'productId',99730239,'productName','Synthetic shift product','type','Venta','quantity',1,'stockBefore',4,'stockAfter',3,'unitCost',10,'referenceId',997302391,'date',stamp);
 PERFORM public.farmi_save_pos_sale_delta((r->>'inventory_revision')::uuid,(r->>'personal_revision')::timestamptz,s,jsonb_build_array(m));
 PERFORM public.farmi_close_cash_shift('${SHIFT}',120.7,'Synthetic fixture');
 END $fixture$;`);
}

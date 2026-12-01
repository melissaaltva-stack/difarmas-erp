export function WorkspaceStatus({cloud,status,error}:{cloud:boolean;status:string;error:string}){
 if(!cloud)return null;
 return <div className={status==='error'?'form-error':'settings-notice'} role="status">
 {status==='loading'?'Cargando espacio de trabajo seguro…':status==='saving'?'Guardando en Supabase…':status==='error'?'No se pudo sincronizar: '+error+' Conserva esta pestaña abierta si tienes cambios pendientes.':'Espacio de trabajo sincronizado con Supabase.'}
 </div>;
}

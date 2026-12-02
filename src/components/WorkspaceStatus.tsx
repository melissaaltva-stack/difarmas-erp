export function WorkspaceStatus({cloud,status,error}:{cloud:boolean;status:string;error:string}){
 if(!cloud||status==='ready')return null;
 const message=status==='loading'?'Cargando espacio de trabajo seguro…':status==='saving'?'Guardando cambios…':status==='error'?'No se pudo sincronizar: '+error+' Conserva esta pestaña abierta si tienes cambios pendientes.':null;
 if(!message)return null;
 return <div className={status==='error'?'form-error':'settings-notice'} role={status==='error'?'alert':'status'}>
 {message}
 </div>;
}

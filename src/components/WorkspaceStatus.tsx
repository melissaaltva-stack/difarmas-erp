export function WorkspaceStatus({cloud,status,error}:{cloud:boolean;status:string;error:string}){
 if(!cloud||status!=='error')return null;
 return <div className="form-error" role="alert">
  {'No se pudo sincronizar: '+error+' Conserva esta pestaña abierta si tienes cambios pendientes.'}
 </div>;
}

import {FarmiButton} from './FarmiButton';
export function WorkspaceStatus({cloud,status,error,loaded,retrySave}:{cloud:boolean;status:string;error:string;loaded?:boolean;retrySave?:()=>Promise<void>}){
 if(!cloud||status!=='error')return null;
 return <div className="form-error" role="alert">
  {'No se pudo sincronizar: '+error+' Conserva esta pestaña abierta si tienes cambios pendientes.'}
  {loaded&&retrySave&&<FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>void retrySave()}>Reintentar guardado seguro</FarmiButton>}
 </div>;
}

import {OperationalSearch} from './OperationalSearch';

export function FinanceHistorySearch({label,placeholder,query,onChange,count,total}:{label:string;placeholder:string;query:string;onChange:(query:string)=>void;count:number;total:number}){
 return <div className="farmi-finance-history-search">
  <OperationalSearch className="search" label={label} clearLabel={'Limpiar búsqueda de '+label.replace(/^Buscar /,'').toLocaleLowerCase('es-HN')} placeholder={placeholder} value={query} onChange={onChange}/>
  <span className="count" role="status">{count} de {total} registros</span>
 </div>;
}

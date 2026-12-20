import {FarmiButton} from './FarmiButton';
import {Plus} from 'lucide-react';
import {OperationalSearch} from './OperationalSearch';

type Props={label:string;clearLabel:string;placeholder:string;value:string;onChange:(value:string)=>void;count:string;createLabel:string;onCreate:()=>void};
export function DirectorySearchToolbar({label,clearLabel,placeholder,value,onChange,count,createLabel,onCreate}:Props){
 return <div className="inventory-toolbar card customer-search-toolbar directory-search-toolbar">
  <div className="customer-search-actions-row">
   <OperationalSearch className="search" label={label} clearLabel={clearLabel} placeholder={placeholder} value={value} onChange={onChange}/>
   <span className="count" role="status">{count}</span>
   <FarmiButton variant="primary" type="button" className="primary" onClick={onCreate}><Plus size={17} aria-hidden="true"/> {createLabel}</FarmiButton>
  </div>
 </div>;
}

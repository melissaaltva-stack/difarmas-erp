import {Menu, PanelLeftClose, Store, UsersRound, Printer, Settings, LayoutDashboard, ShoppingCart, Boxes, Truck, BarChart3} from 'lucide-react';
import type {NavigationCommand} from './NavigationSearch';

const entries=[
 ['dashboard','Inicio',LayoutDashboard],
 ['ventas','POS',ShoppingCart],
 ['inventario','Inventario',Boxes],
 ['facturacion_estandar','Facturar',Printer],
 ['purchase-new','Compras',Truck],
 ['clientes','Clientes',UsersRound],
 ['reportes','Reportes',BarChart3],
 ['tienda_online','Tienda',Store],
 ['configuracion','Ajustes',Settings],
] as const;

type Props={
 commands:NavigationCommand[];
 expanded:boolean;
 drawer:boolean;
 toggle:()=>void;
 openMobile:()=>void;
};
export function WorkRail({commands,expanded,drawer,toggle,openMobile}:Props){
 const items=entries.flatMap(([key,label,Icon])=>{
  const action=commands.find(item=>item.id===key);
  if(!action)return [];
  return [<button type="button" key={key} title={action.title} aria-label={'Ir a '+action.title}
    aria-current={action.current?'page':undefined} onClick={action.onSelect}>
    <Icon size={20} strokeWidth={1.8} aria-hidden="true"/><span>{label}</span>
  </button>];
 });
 return <nav className="work-rail" aria-label="Accesos de trabajo" inert={drawer}>
  <div className="rail-brand" aria-label="Farmi">Farmi<span>.</span></div>
  <button className="rail-all" type="button" aria-controls="farmi-navigation" aria-expanded={expanded} onClick={toggle} title="Menú completo">
   {expanded?<PanelLeftClose size={20}/>:<Menu size={20}/>}<span>{expanded?'Ocultar':'Menú'}</span>
  </button>
  <div className="rail-items">{items}</div>
  <button type="button" className="rail-more" aria-controls="farmi-navigation" aria-expanded={drawer} onClick={openMobile}><Menu size={20}/><span>Más</span></button>
 </nav>;
}

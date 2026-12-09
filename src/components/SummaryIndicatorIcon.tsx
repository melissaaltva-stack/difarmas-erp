import {Activity,AlertTriangle,ArrowDownLeft,ArrowUpRight,Award,Bell,BellRing,BookOpen,Boxes,Calculator,CalendarDays,CalendarClock,ChartPie,CheckCircle2,ClipboardList,Clock3,DollarSign,FileText,History,Landmark,ListChecks,Package,Percent,ReceiptText,Scale,ShoppingCart,Target,TrendingUp,Truck,UsersRound,UserRound,UserX,Wallet,WalletCards,Link2,RefreshCw,Tag,ShieldCheck} from 'lucide-react';

const byLabel:Record<string,typeof Activity>={
 'Meta mensual':Target,'Meta diaria':CalendarDays,'Punto de equilibrio':Scale,'Equilibrio diario':Calculator,
 'Alertas activas':Bell,'Sin leer':BellRing,'Críticas':AlertTriangle,'Prioridad alta':Clock3,
 'Clientes activos':UsersRound,'Mayoristas':Truck,'Recompra sugerida':RefreshCw,'Clientes inactivos':UserX,'Seguimientos para hoy o vencidos':CalendarClock,
 'Saldo inicial':Wallet,'Entradas del día':ArrowDownLeft,'Salidas del día':ArrowUpRight,'Efectivo esperado':Calculator,
 'Ingresos contabilizados':ArrowDownLeft,'Costos contabilizados':Boxes,'Gastos contabilizados':ReceiptText,'Resultado del período':Scale,
 'Ventas netas del ERP (sin ISV)':ShoppingCart,'Compras recibidas':Truck,'Gastos registrados':ReceiptText,
 'Debe período':ArrowDownLeft,'Haber período':ArrowUpRight,'Resultado contabilizado':Scale,
 'Ventas netas sin ISV':ShoppingCart,'Utilidad bruta':TrendingUp,'Resultado operativo':Scale,'Compras':Truck,'Gastos':ReceiptText,'Por cobrar':ArrowDownLeft,'Por pagar':ArrowUpRight,
 'Productos diferentes':Package,'Solicitudes registradas':ClipboardList,'Unidades solicitadas':Boxes,
 'Productos analizados':Package,'Reposición sugerida':Truck,'Sin ventas registradas':History,'Estimado con ISV':Calculator,
 'Productos planificados':Package,'Cantidad planificada':Boxes,'Inversión planificada':WalletCards,'Presupuesto disponible':Wallet,
 'Facturación':ReceiptText,'Ventas sin ISV':ShoppingCart,'Costos históricos':Boxes,'Costo histórico':Boxes,'Margen bruto':Percent,'ISV':Calculator,'Facturas':FileText,'Saldo':Wallet,'Total facturado':ReceiptText,'Pagado':CheckCircle2,
 'Productos':Package,'Vinculados':Link2,'Pendientes':Clock3,'Propuestas guardadas':FileText,
 'Vendedores con movimientos':UsersRound,'Comisión estimada total':Award,'Ventas netas sin vendedor':UserX,
 'Estado':ShieldCheck,'Total':Calculator,'Completadas':CheckCircle2,'En proceso':Activity,'Vencidas':AlertTriangle,'Cumplimiento':ListChecks,
 'Margen':Percent,'Mayor utilidad':Award,'Horizonte':CalendarDays,'Ritmo':Activity,'Proyección':TrendingUp,'Cartera':WalletCards,'Proveedores':Truck,'Stock crítico':AlertTriangle,
 'Categorías':Boxes,'Mayor categoría':Award,'Concentración':ChartPie,'Apertura':Wallet,'Esperado':Calculator,'Contado':DollarSign,'Diferencia':Scale,
 'Activos':CheckCircle2,'Inactivos':UserX,'Costo':ReceiptText,'Precio actual':Tag,'Nuevo margen':Percent,'Oportunidades':Target,
 'Ventas':ShoppingCart,'Utilidad':TrendingUp,'Resultado':Scale,'Meta':Target,'Ventas acumuladas':ReceiptText,
};
function iconFor(label:string){
 if(byLabel[label])return byLabel[label];
 const s=label.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 if(/equilibrio|diferencia|resultado/.test(s))return Scale;
 if(/diari|hoy|seman|meses|horizonte/.test(s)&&/meta|venta|plazo/.test(s))return CalendarDays;
 if(/meta|objetivo|brecha|falta vender|falta para/.test(s))return Target;
 if(/margen|descuento|porcentaje/.test(s))return Percent;
 if(/utilidad|proyeccion|proyectad|pronostico/.test(s))return TrendingUp;
 if(/entradas|cobros|cobrar|ingresos/.test(s))return ArrowDownLeft;
 if(/salidas|pagos|pagar/.test(s))return ArrowUpRight;
 if(/compra|reposicion|reponer|proveedor/.test(s))return Truck;
 if(/vencid|critico|riesgo|urgente|alerta/.test(s))return AlertTriangle;
 if(/pendiente|espera|seguimiento/.test(s))return Clock3;
 if(/producto|inventario|stock|unidades/.test(s))return Package;
 if(/precio|promocion|campana/.test(s))return Tag;
 if(/cliente|vendedor|colaborador/.test(s))return UsersRound;
 if(/factur|gasto|costo/.test(s))return ReceiptText;
 if(/ventas|venta/.test(s))return ShoppingCart;
 if(/saldo|caja|efectivo|inversion|presupuesto|cartera/.test(s))return Wallet;
 if(/solicitud|accion|revisar|tarea/.test(s))return ClipboardList;
 return Activity;
}
export function SummaryIndicatorIcon({label}:{label:string|number}){const Icon=iconFor(String(label));return <Icon className="summary-indicator-icon" size={18} aria-hidden="true" focusable="false"/>;}

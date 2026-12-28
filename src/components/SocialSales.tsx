import {FarmiInput,FarmiSelect,FarmiTextarea} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {OperationalSearch} from './OperationalSearch';
import {FarmiFilterBar,FarmiFilterField} from './FarmiFilters';
import {directoryMatches} from '../services/directorySearch';
import {publishFloatingFeedback} from '../services/floatingAlerts';
import {spanishTextProps} from '../services/spanishAccents';
import {STORE_KEY,LINKS_KEY,defaultLinks,safeLoad,type Channel,type Stage,type Lead,type SocialLinks,type useSocialWorkspace} from '../hooks/useSessionWorkspaces';
import {WorkspaceStatus} from './WorkspaceStatus';
import type {SetStateAction} from 'react';
import {ListPagination,useListPagination} from './ListPagination';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, Camera, Users, Music2, Plus, Send, ShoppingBag, CheckCircle2, Clock3, UserRound, ExternalLink, Copy, Trash2 } from 'lucide-react';
import type { Customer, ErpSettings, Product } from '../domain/types';

const stages:Stage[]=['Nuevo','En atención','Esperando cliente','Pedido confirmado','Cerrado'];
const channels:Channel[]=['WhatsApp','Instagram','Facebook','TikTok','Otro'];
const blankLead=():Omit<Lead,'id'|'createdAt'|'updatedAt'>=>({customerName:'',phone:'',channel:'WhatsApp',topic:'Consulta de producto',status:'Nuevo',notes:'',productIds:[]});

const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL',maximumFractionDigits:2}).format(n);

const phoneDigits=(phone:string)=>phone.replace(/\D/g,'');
const channelIcon=(channel:Channel)=>channel==='WhatsApp'?MessageCircle:channel==='Instagram'?Camera:channel==='Facebook'?Users:channel==='TikTok'?Music2:ShoppingBag;

type SocialProps={workspace:ReturnType<typeof useSocialWorkspace>;products:Product[];customers:Customer[];settings:ErpSettings;userId:string;canImportLegacy:boolean};
export function SocialSales(props:SocialProps){
 const workspace=props.workspace;
 if(!workspace.loaded)return workspace.status==='error'?<div className="content"><WorkspaceStatus {...workspace}/><FarmiButton variant="secondary" type="button" className="secondary" onClick={workspace.retryLoad}>Reintentar conexión</FarmiButton></div>:<div className="farmi-workspace-loading" role="status" aria-label="Cargando espacio de trabajo" aria-busy="true"><span aria-hidden="true"/></div>;
 return <><WorkspaceStatus {...workspace}/><SocialSalesEditor {...props} workspace={workspace}/></>;
}
function SocialSalesEditor({products,customers,settings,userId,canImportLegacy,workspace}:SocialProps){
  const storeKey=STORE_KEY+'_'+userId, linksKey=LINKS_KEY+'_'+userId;
  const {leads,links}=workspace.value;
  const setLeads=(next:SetStateAction<Lead[]>)=>workspace.setValue(current=>({...current,leads:typeof next==='function'?next(current.leads):next}));
  const setLinks=(next:SetStateAction<SocialLinks>)=>workspace.setValue(current=>({...current,links:typeof next==='function'?next(current.links):next}));
  const nextLeadId=useRef(Math.max(Date.now(),...leads.map(lead=>Number.isSafeInteger(lead.id)?lead.id+1:0)));
  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState<'Todos'|Stage>('Todos');
  const [channelFilter,setChannelFilter]=useState<'Todos'|Channel>('Todos');
  const [productQuery,setProductQuery]=useState('');
  const [customerQuery,setCustomerQuery]=useState('');
  const [selectedId,setSelectedId]=useState<number|null>(null);
  const [showForm,setShowForm]=useState(false);
  const [form,setForm]=useState(blankLead);
  const [message,setMessage]=useState('');
  const [notice,setNotice]=useState('');
  useEffect(()=>{if(workspace.cloud)return;try{localStorage.setItem(storeKey,JSON.stringify(leads));}catch{setNotice('No se pudieron guardar los contactos en este navegador. Copia la información importante.');}},[leads]);
  useEffect(()=>{if(workspace.cloud)return;try{localStorage.setItem(linksKey,JSON.stringify(links));}catch{}},[links]);
  const hasLegacy = canImportLegacy && userId !== 'farmi-demo-local' && (safeLoad<Lead[]>(STORE_KEY,[]).length>0 || Object.keys(safeLoad<Partial<SocialLinks>>(LINKS_KEY,{})).length>0);
  const importLegacy=()=>{if(!window.confirm('Los registros antiguos de este navegador no identifican a su propietario. Confirma que pertenecen a esta cuenta antes de copiarlos.'))return;const old=safeLoad<Lead[]>(STORE_KEY,[]);setLeads(current=>[...current,...old.filter(item=>!current.some(row=>row.id===item.id))]);setLinks(current=>({...defaultLinks,...safeLoad<Partial<SocialLinks>>(LINKS_KEY,{}),...Object.fromEntries(Object.entries(current).filter(([,value])=>value))}));setNotice('');publishFloatingFeedback('info','Registros incorporados','Se incorporaron al espacio de trabajo; el respaldo anterior permanece intacto.');};
  const filtered=useMemo(()=>leads.filter(l=>(filter==='Todos'||l.status===filter)&&(channelFilter==='Todos'||l.channel===channelFilter)&&directoryMatches([l.customerName,l.phone,l.topic,l.channel,l.notes],query)).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)),[leads,filter,channelFilter,query]);
 const pagination=useListPagination(filtered,JSON.stringify([query,filter,channelFilter]));
 const availableProducts=useMemo(()=>products.filter(p=>!p.archivedAt&&p.stock>0),[products]);
 const matchingProducts=useMemo(()=>availableProducts.filter(p=>directoryMatches([p.name,p.code,p.presentation,p.laboratory],productQuery)),[availableProducts,productQuery]);
 const productPage=useListPagination(matchingProducts,JSON.stringify([productQuery,selectedId]),12);
 const availableCustomers=useMemo(()=>customers.filter(c=>c.active&&c.phone),[customers]);
 const matchingCustomers=useMemo(()=>availableCustomers.filter(c=>directoryMatches([c.name,c.phone],customerQuery)),[availableCustomers,customerQuery]);
  const selected=leads.find(l=>l.id===selectedId)??null;
  const count=(stage:Stage)=>leads.filter(l=>l.status===stage).length;
  const openNew=()=>{setForm(blankLead());setShowForm(true);setNotice('');};
  const saveLead=()=>{if(!form.customerName.trim()){setNotice('Escribe el nombre del cliente.');return;}const now=new Date().toISOString();const id=Math.max(Date.now(),nextLeadId.current+1);nextLeadId.current=id;const lead:Lead={...form,id,customerName:form.customerName.trim(),phone:form.phone.trim(),topic:form.topic.trim()||'Consulta general',notes:form.notes.trim(),createdAt:now,updatedAt:now};setLeads(current=>[lead,...current]);setSelectedId(lead.id);setShowForm(false);setForm(blankLead());setNotice('');publishFloatingFeedback('info','Conversación añadida','La conversación se incorporó al espacio de trabajo.');};
  const updateLead=(id:number,patch:Partial<Lead>)=>setLeads(current=>current.map(l=>l.id===id?{...l,...patch,updatedAt:new Date().toISOString()}:l));
  const createWhatsAppUrl=(lead:Lead,text:string)=>{const number=phoneDigits(lead.phone);return number?'https://wa.me/'+number+'?text='+encodeURIComponent(text):'';};
  const makeProductMessage=(product:Product)=>'Hola, gracias por contactar a DIFARMÁS. '+product.name+' ('+product.presentation+') tiene precio de '+money(product.retail)+'. Disponibilidad sujeta a confirmación. ¿Desea que le ayudemos con su pedido?';
  const replyTemplates=[
    {label:'Consultar disponibilidad',text:'¡Hola! Gracias por contactar a DIFARMÁS. Con gusto verificamos disponibilidad y precio actualizado. ¿Qué presentación necesita?'},
    {label:'Datos para pedido',text:'Para preparar su pedido, por favor compártanos su nombre, teléfono y si prefiere recogerlo o consultar entrega. Confirmaremos existencia y total antes de cerrar la compra.'},
    {label:'Pedido confirmado',text:'¡Gracias por su compra en DIFARMÁS! Su pedido quedó registrado. Le confirmaremos los detalles de entrega o recogida por este medio.'},
    {label:'Seguimiento',text:'¡Hola! Le escribimos de DIFARMÁS para dar seguimiento a su consulta. ¿Desea que le ayudemos con algo más?'}
  ];
  const whatsappNumber=phoneDigits(links.whatsapp||settings.phone);
  const sendMessage=()=>{if(!selected){setNotice('Selecciona una conversación primero.');return;}const url=createWhatsAppUrl(selected,message);if(!url){setNotice('Registra el teléfono del cliente con código de país para abrir WhatsApp.');return;}window.open(url,'_blank','noopener,noreferrer');};
  return <div className="content social-sales">
    <div className="social-notice"><MessageCircle size={18}/><div><strong>Centro de atención comercial</strong><p>Registra manualmente los mensajes que recibes, controla su estado y abre WhatsApp con respuestas preparadas. La recepción automática requiere conectar las API oficiales. {workspace.cloud?'Los registros se sincronizan de forma privada por cuenta.':'Los registros se guardan por cuenta en este navegador y aún no se sincronizan.'} Evita incluir datos de salud sensibles. Cambiar a «Pedido confirmado» solo actualiza el seguimiento: todavía no crea un pedido ni reserva inventario en el ERP.</p></div></div>
    {hasLegacy&&<FarmiButton variant="secondary" type="button" className="secondary" onClick={importLegacy}>Importar registros anteriores de este navegador</FarmiButton>}
    {notice&&<div className="settings-notice" role="status">{notice}<button onClick={()=>setNotice('')} aria-label="Cerrar aviso">×</button></div>}
    <div className="grid metrics social-metrics">
      <article className="card metric"><div className="metric-top"><span>Conversaciones</span><MessageCircle size={20}/></div><strong>{leads.length}</strong><small>Total registradas</small></article>
      <article className="card metric"><div className="metric-top"><span>Nuevas</span><Plus size={20}/></div><strong>{count('Nuevo')}</strong><small>Por atender</small></article>
      <article className="card metric"><div className="metric-top"><span>En seguimiento</span><Clock3 size={20}/></div><strong>{count('En atención')+count('Esperando cliente')}</strong><small>Abiertas</small></article>
      <article className="card metric"><div className="metric-top"><span>Pedidos confirmados</span><CheckCircle2 size={20}/></div><strong>{count('Pedido confirmado')}</strong><small>Listos para coordinar</small></article>
    </div>

    <div className="social-workspace">
      <section className="card social-inbox">
        <div className="card-title"><div><h3>Bandeja de conversaciones</h3></div><FarmiButton variant="primary" type="button" className="primary" onClick={openNew}><Plus size={16}/> Nueva conversación</FarmiButton></div>
        <div className="farmi-finance-history-search"><OperationalSearch className="search social-search" label="Buscar conversaciones" clearLabel="Limpiar búsqueda de conversaciones" placeholder="Buscar nombre, teléfono o consulta" value={query} onChange={setQuery}/><span className="count" role="status">{filtered.length} de {leads.length} conversaciones</span></div>
        <FarmiFilterBar label="Filtros de conversaciones"><FarmiFilterField label="Etapa" icon="status"><FarmiSelect value={filter} onChange={e=>setFilter(e.target.value as 'Todos'|Stage)}><option>Todos</option>{stages.map(s=><option key={s}>{s}</option>)}</FarmiSelect></FarmiFilterField><FarmiFilterField label="Filtrar por canal" icon="type"><FarmiSelect value={channelFilter} onChange={e=>setChannelFilter(e.target.value as 'Todos'|Channel)}><option>Todos</option>{channels.map(c=><option key={c}>{c}</option>)}</FarmiSelect></FarmiFilterField><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{setQuery('');setFilter('Todos');setChannelFilter('Todos');}}>Limpiar filtros</FarmiButton></FarmiFilterBar>
        <ListPagination {...pagination} position="top"/><div className="social-lead-list">{pagination.rows.map(lead=>{const Icon=channelIcon(lead.channel);return <button type="button" aria-pressed={selectedId===lead.id} key={lead.id} className={selectedId===lead.id?'social-lead selected':'social-lead'} onClick={()=>{setSelectedId(lead.id);setMessage('');}}><span className="social-channel-icon"><Icon size={17}/></span><span className="social-lead-main"><strong>{lead.customerName}</strong><small>{lead.channel} · {lead.topic}</small><small>{new Date(lead.updatedAt).toLocaleString('es-HN',{dateStyle:'short',timeStyle:'short'})}</small></span><span className={'social-stage stage-'+lead.status.toLowerCase().replace(/ /g,'-')}>{lead.status}</span></button>})}{filtered.length===0&&<div className="social-empty"><UserRound size={26}/><strong>{leads.length?'No hay conversaciones que coincidan con los filtros.':'No hay conversaciones'}</strong>{!leads.length&&<p>Registra un mensaje entrante para iniciar el seguimiento.</p>}</div>}</div><ListPagination {...pagination} position="bottom"/>
      </section>
      <section className="card social-detail">
        {!selected?<div className="social-empty social-empty-large"><MessageCircle size={38}/><h3>Selecciona una conversación</h3><p>O crea una nueva para registrar la consulta de un cliente.</p> </div>:<>
          {!filtered.some(lead=>lead.id===selected.id)&&<p className="social-hint" role="status">La conversación seleccionada no coincide con los filtros de la bandeja.</p>}<div className="card-title"><div><span className="pill">{selected.channel}</span><h3>{selected.customerName}</h3><p>{selected.phone||'Teléfono no registrado'} · {selected.topic}</p></div><FarmiButton variant="danger" size="icon" type="button" className="icon-btn" aria-label="Eliminar conversación" title="Eliminar conversación" onClick={()=>{if(window.confirm('¿Eliminar esta conversación del registro?')){setLeads(current=>current.filter(l=>l.id!==selected.id));setSelectedId(null);}}}><Trash2 size={16}/></FarmiButton></div>
          <div className="social-detail-fields"><label>Estado<FarmiSelect value={selected.status} onChange={e=>updateLead(selected.id,{status:e.target.value as Stage})}>{stages.map(s=><option key={s}>{s}</option>)}</FarmiSelect></label><label>Canal<FarmiSelect value={selected.channel} onChange={e=>updateLead(selected.id,{channel:e.target.value as Channel})}>{channels.map(c=><option key={c}>{c}</option>)}</FarmiSelect></label></div>
          <label className="social-notes-label">Notas internas<FarmiTextarea rows={3} value={selected.notes} {...spanishTextProps(value=>updateLead(selected.id,{notes:value}))} placeholder="Presentación solicitada, dirección de entrega, seguimiento..."/></label>
          <div className="social-product-picker"><h4><ShoppingBag size={16}/> Compartir información de productos</h4><p data-farmi-description="">Selecciona un producto para preparar un mensaje con el precio minorista registrado.</p><div className="farmi-social-local-search"><label>Buscar productos disponibles<FarmiInput value={productQuery} onChange={e=>setProductQuery(e.target.value)} placeholder="Nombre, código o presentación"/></label><span className="count" role="status">{matchingProducts.length} de {availableProducts.length} productos</span></div>{productPage.pages>1&&<ListPagination {...productPage} pageSize={12} position="top"/>}<div className="social-products">{productPage.rows.map(product=><button key={product.id} className="social-product" onClick={()=>{setMessage(makeProductMessage(product));if(!selected.productIds.includes(product.id))updateLead(selected.id,{productIds:[...selected.productIds,product.id]});}}><span><strong>{product.name}</strong><small>{product.presentation} · Existencia: {product.stock}</small></span><b>{money(product.retail)}</b></button>)}{matchingProducts.length===0&&<p>{availableProducts.length?'No hay productos que coincidan con la búsqueda.':'No hay productos con existencia registrada.'}</p>}</div>{productPage.pages>1&&<ListPagination {...productPage} pageSize={12} position="bottom"/>}</div>
          <div className="social-replies"><h4>Respuestas rápidas</h4><div>{replyTemplates.map(t=><FarmiButton actionTone="none" variant="secondary" key={t.label} className="secondary" onClick={()=>setMessage(t.text)}>{t.label}</FarmiButton>)}</div></div>
          <label className="social-message-label">Mensaje para WhatsApp<FarmiTextarea rows={4} value={message} {...spanishTextProps(value=>setMessage(value))} placeholder="Escribe una respuesta o elige una plantilla..."/></label>
          <div className="social-message-actions"><FarmiButton variant="secondary" className="secondary" onClick={()=>{if(!navigator.clipboard){setNotice('El portapapeles no está disponible.');return;}void navigator.clipboard.writeText(message).then(()=>publishFloatingFeedback('success','Mensaje copiado','El mensaje se copió al portapapeles.')).catch(()=>setNotice('No se pudo copiar el mensaje.'));}} disabled={!message.trim()}><Copy size={15}/> Copiar mensaje</FarmiButton><FarmiButton variant="primary" className="primary" onClick={sendMessage} disabled={!selected.phone.trim()||!message.trim()}><Send size={15}/> Abrir chat con mensaje</FarmiButton></div>
          {selected.channel!=='WhatsApp'&&<p className="social-hint">Esta conversación proviene de {selected.channel}. El botón de envío abre WhatsApp si el cliente tiene teléfono registrado; para responder dentro de la red original, usa el enlace del perfil.</p>}
        </>}
      </section>
    </div>
    <section className="card social-links-card">
      <div className="card-title"><div><h3><ExternalLink size={17}/> Canales y perfiles de DIFARMÁS</h3><p data-farmi-description="">Configura los teléfonos y enlaces públicos para acceder rápidamente a cada canal.</p></div></div>
      <div className="social-links-grid">
        <label>WhatsApp (teléfono con código de país)<FarmiInput value={links.whatsapp} onChange={e=>setLinks({...links,whatsapp:e.target.value})} placeholder={settings.phone||'504XXXXXXXX'} /></label>
        <label>Instagram (URL del perfil)<FarmiInput value={links.instagram} onChange={e=>setLinks({...links,instagram:e.target.value})} placeholder="https://instagram.com/tu_perfil"/></label>
        <label>Facebook (URL de la página)<FarmiInput value={links.facebook} onChange={e=>setLinks({...links,facebook:e.target.value})} placeholder="https://facebook.com/tu_pagina"/></label>
        <label>TikTok (URL del perfil)<FarmiInput value={links.tiktok} onChange={e=>setLinks({...links,tiktok:e.target.value})} placeholder="https://tiktok.com/@tu_perfil"/></label>
      </div>
      <div className="social-profile-actions">{(links.whatsapp||settings.phone) ? <a className="secondary" href={'https://wa.me/'+whatsappNumber} target="_blank" rel="noreferrer"><MessageCircle size={15}/> Abrir WhatsApp</a>:null}{links.instagram&&<a className="secondary" href={links.instagram} target="_blank" rel="noreferrer"><Camera size={15}/> Instagram</a>}{links.facebook&&<a className="secondary" href={links.facebook} target="_blank" rel="noreferrer"><Users size={15}/> Facebook</a>}{links.tiktok&&<a className="secondary" href={links.tiktok} target="_blank" rel="noreferrer"><Music2 size={15}/> TikTok</a>}</div>
    </section>
    <section className="card social-customer-shortcuts"><div className="card-title"><div><h3>Clientes registrados en el ERP</h3><p data-farmi-description="">Usa un contacto existente para crear una conversación con menos captura manual.</p></div></div><div className="farmi-social-local-search"><label>Buscar cliente registrado<FarmiInput value={customerQuery} onChange={e=>setCustomerQuery(e.target.value)} placeholder="Nombre o teléfono"/></label><span className="count" role="status">{Math.min(12,matchingCustomers.length)} de {matchingCustomers.length} coincidencias</span></div><div className="social-customer-list">{matchingCustomers.slice(0,12).map(c=><FarmiButton actionTone="none" variant="secondary" key={c.id} className="secondary" onClick={()=>{setForm({...blankLead(),customerName:c.name,phone:c.phone,channel:'WhatsApp',topic:'Seguimiento a cliente'});setShowForm(true);}}><UserRound size={15}/>{c.name}</FarmiButton>)}{matchingCustomers.length===0&&<p>{availableCustomers.length?'No hay clientes que coincidan con la búsqueda.':'No hay clientes activos con teléfono registrado.'}</p>}</div></section>
    {showForm&&<div className="modal-backdrop"><div className="modal social-modal" role="dialog" aria-modal="true" aria-labelledby="social-modal-title"><div className="modal-head"><div><h3 id="social-modal-title">Nueva conversación</h3><p data-farmi-description="">Registra una consulta recibida por WhatsApp u otra red.</p></div><button className="icon-btn" onClick={()=>setShowForm(false)} aria-label="Cerrar">×</button></div><div className="form-grid"><label>Nombre del cliente *<FarmiInput autoFocus value={form.customerName} onChange={e=>setForm({...form,customerName:e.target.value})} placeholder="Nombre o negocio"/></label><label>Teléfono con código de país<FarmiInput value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})} placeholder="504XXXXXXXX"/></label><label>Canal<FarmiSelect value={form.channel} onChange={e=>setForm({...form,channel:e.target.value as Channel})}>{channels.map(c=><option key={c}>{c}</option>)}</FarmiSelect></label><label>Motivo de consulta<FarmiInput value={form.topic} onChange={e=>setForm({...form,topic:e.target.value})} placeholder="Precio, disponibilidad, pedido..."/></label><label className="social-modal-full">Notas iniciales<FarmiTextarea rows={3} value={form.notes} {...spanishTextProps(value=>setForm({...form,notes:value}))} placeholder="Producto solicitado, presentación, entrega..."/></label></div><div className="modal-actions"><FarmiButton variant="secondary" className="secondary" onClick={()=>setShowForm(false)}>Cancelar</FarmiButton><FarmiButton variant="primary" className="primary" data-farmi-enter-default="true" onClick={saveLead}><Plus size={16}/> Registrar conversación</FarmiButton></div></div></div>}
  </div>;
}

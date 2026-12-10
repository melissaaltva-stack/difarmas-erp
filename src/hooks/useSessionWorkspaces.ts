import type {CartItem} from '../domain/types';
import {useAccountWorkspace,type WorkspaceOptions} from './useAccountWorkspace';

export type OrderDraft={id:string;tabTitle?:string;customer:string;customerRtn:string;customerCode?:string;items:CartItem[];priceList?:'Precio de venta 1'|'Precio de venta mayoreo'};
export const draftKey=(userId:string)=>'farmi_orders_create_drafts_'+userId;
export const tabTitleKey=(userId:string)=>'farmi_orders_tab_titles_'+userId;
const readDrafts=(userId:string):OrderDraft[]=>{try{const value=JSON.parse(localStorage.getItem(draftKey(userId))||'[]');return Array.isArray(value)?value.filter(item=>item&&typeof item.id==='string'&&Array.isArray(item.items)):[];}catch{return [];}};
const readSavedTabTitles=(userId:string):Record<string,string>=>{try{const value=JSON.parse(localStorage.getItem(tabTitleKey(userId))||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return {};}};
export type DraftWorkspace={drafts:OrderDraft[];titles:Record<string,string>};
export type Channel = 'WhatsApp' | 'Instagram' | 'Facebook' | 'TikTok' | 'Otro';
export type Stage = 'Nuevo' | 'En atención' | 'Esperando cliente' | 'Pedido confirmado' | 'Cerrado';
export type Lead = { id:number; customerName:string; phone:string; channel:Channel; topic:string; status:Stage; notes:string; productIds:number[]; createdAt:string; updatedAt:string };
export type SocialLinks = { whatsapp:string; instagram:string; facebook:string; tiktok:string };
export const STORE_KEY='difarmas_social_sales_v1';
export const LINKS_KEY='difarmas_social_links_v1';
export const defaultLinks:SocialLinks={whatsapp:'',instagram:'',facebook:'',tiktok:''};
export const safeLoad=<T,>(key:string,fallback:T):T=>{try{const value=localStorage.getItem(key);return value?JSON.parse(value) as T:fallback;}catch{return fallback;}};
export type SocialWorkspace={leads:Lead[];links:SocialLinks};

export function useOrderWorkspace(userId:string,options:WorkspaceOptions){
 return useAccountWorkspace<DraftWorkspace>(userId,'order_drafts',()=>{const saved=readDrafts(userId);return {drafts:saved.length?saved:[{id:'new-initial-'+userId,customer:'',customerRtn:'',items:[]}],titles:readSavedTabTitles(userId)};},v=>Array.isArray(v.drafts)&&v.drafts.every(d=>d&&typeof d.id==='string'&&Array.isArray(d.items))&&!!v.titles&&typeof v.titles==='object'&&!Array.isArray(v.titles),options);
}
export function useSocialWorkspace(userId:string,options:WorkspaceOptions){
 return useAccountWorkspace<SocialWorkspace>(userId,'social_sales',()=>({leads:safeLoad<Lead[]>(STORE_KEY+'_'+userId,[]),links:{...defaultLinks,...safeLoad<Partial<SocialLinks>>(LINKS_KEY+'_'+userId,{})}}),v=>Array.isArray(v.leads)&&!!v.links&&Object.keys(defaultLinks).every(k=>typeof v.links[k as keyof SocialLinks]==='string'),options);
}

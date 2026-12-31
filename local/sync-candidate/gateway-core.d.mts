import type {KeyObject} from 'node:crypto';
export class SyncGatewayError extends Error{status:number;constructor(status:number)}
export function createSyncGateway(options:{issuer:string;cloudPrivateKey:KeyObject;verifyUser:(token:string)=>Promise<{id:string}|null>;rpc:(name:string,args:Record<string,unknown>)=>Promise<unknown>;clock?:()=>number}):(request:{method?:string;authorization?:string;body:unknown})=>Promise<{status:number;body:unknown}>;

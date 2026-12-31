import type {KeyObject} from 'node:crypto';
export function createSupabaseSyncGateway(config:{apiUrl:string;serviceKey:string;cloudPrivateKey:KeyObject;issuer?:string}):(request:{method?:string;authorization?:string;body:unknown})=>Promise<{status:number;body:unknown}>;

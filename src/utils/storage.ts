// Local storage is a convenience cache, not the authority for synchronized accounts.
export function loadJson<T>(key:string,fallback:T):T{try{const raw=localStorage.getItem(key);return raw===null?fallback:JSON.parse(raw) as T;}catch{return fallback;}}
export function saveJson<T>(key:string,value:T):boolean{try{localStorage.setItem(key,JSON.stringify(value));return true;}catch{return false;}}
export function loadNumber(key:string,fallback:number):number{try{const raw=localStorage.getItem(key);const value=raw===null?NaN:Number(raw);return Number.isFinite(value)?value:fallback;}catch{return fallback;}}
export function saveNumber(key:string,value:number):boolean{try{localStorage.setItem(key,String(value));return true;}catch{return false;}}

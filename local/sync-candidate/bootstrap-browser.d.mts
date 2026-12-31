export type SyncTransferReceipt={exportId:string;actorId:string;checksum:string;bytes:number;createdAt:string};
export type EncryptedTransferFile={format:'farmi-sync-transfer-file-v1';receipt:SyncTransferReceipt;encrypted:unknown};
export function readAndEncryptBootstrap(client:unknown,userId:string,phrase:string):Promise<EncryptedTransferFile>;
export function encryptBrowserBootstrap(response:unknown,receipt:unknown,phrase:string):Promise<unknown>;

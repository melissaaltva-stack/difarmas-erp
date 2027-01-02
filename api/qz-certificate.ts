import { authorizeQzRequest, type QzRequest, type QzResponse } from '../server/qz-auth.js';

/** Keep the unsigned/prompt fallback explicit; do not advertise a signing
 * capability when QZ sends an opaque, uninspectable digest to the signer. */
export default async function handler(req:QzRequest,res:QzResponse){
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Vary','Authorization');
  if(req.method!=='GET')return res.status(405).json({error:'Usa GET para consultar el certificado.'});
  const auth=await authorizeQzRequest(req);
  if(!auth.ok)return res.status(auth.status).json({error:auth.error});
  return res.status(404).json({configured:false});
}

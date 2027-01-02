import { authorizeQzRequest, type QzRequest, type QzResponse } from '../server/qz-auth.js';

/**
 * QZ Tray 2.3.0 gives the callback an opaque SHA-256 hash, not the original
 * operation/parameters. Signing that hash blindly would authorize any command
 * understood by QZ. Until an inspectable, validated and allowlisted protocol
 * is implemented, no operation is eligible for silent printing.
 * The existing browser flow supports ordinary user-approved QZ printing.
 */
export default async function handler(req:QzRequest,res:QzResponse){
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Vary','Authorization');
  if(req.method!=='POST')return res.status(405).json({error:'Usa POST para firmar la solicitud.'});
  const auth=await authorizeQzRequest(req);
  if(!auth.ok)return res.status(auth.status).json({error:auth.error});
  return res.status(503).json({error:'La impresión silenciosa no está habilitada. Utiliza el modo de impresión con confirmación.'});
}

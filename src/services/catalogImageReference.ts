/** Internal immutable asset identifier, never use it as an HTML image URL. */
export function isCatalogImageReference(value:unknown):value is string{
 return typeof value==='string'&&/^farmi-image:v1:[0-9a-f]{64}$/.test(value);
}

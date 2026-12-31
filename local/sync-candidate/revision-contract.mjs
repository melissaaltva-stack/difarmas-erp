// Existing Farmi snapshot revision contract. Keep timestamps as strings
// (including PostgreSQL microseconds) rather than round through JS Date.
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const timestamp=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(x)&&Number.isFinite(Date.parse(x));
export function validRevision(rev){
 return !!rev&&typeof rev==='object'&&!Array.isArray(rev)&&Object.keys(rev).sort().join(',')==='inventory_revision,personal_revision'&&uuid(rev.inventory_revision)&&(rev.personal_revision===null||timestamp(rev.personal_revision));
}
export function revisionOf(result){
 const revision={inventory_revision:result?.inventory_revision,personal_revision:result?.personal_revision};
 if(!validRevision(revision))throw Error('Snapshot revision not confirmed');
 return revision;
}

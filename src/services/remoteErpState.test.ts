import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const query: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const method of ['select', 'eq', 'insert', 'update', 'maybeSingle', 'single']) query[method] = vi.fn();
  return { query, client: { from: vi.fn(() => query), rpc: vi.fn() } };
});

vi.mock('./supabaseClient', () => ({ requireSupabase: () => mocks.client }));

const emptySnapshot = {
  customers: [], products: [], sales: [], purchases: [], expenses: [],
  receivables: [], payables: [], inventoryMovements: [],
  monthlyGoal: 100000, fixedExpenses: 25000,
};

function chainQuery() {
  for (const method of ['select', 'eq', 'insert', 'update']) mocks.query[method].mockReturnValue(mocks.query);
}

describe('remoteErpState', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    chainQuery();
  });

  it('returns null when the account has no cloud snapshot', async () => {
    mocks.query.maybeSingle.mockResolvedValue({ data: null, error: null });
    const { loadErpSnapshot } = await import('./remoteErpState');
    await expect(loadErpSnapshot('user-1')).resolves.toBeNull();
    expect(mocks.client.from).toHaveBeenCalledWith('erp_state');
    expect(mocks.query.eq).toHaveBeenCalledWith('user_id', 'user-1');
  });

  it('loads and normalizes a valid cloud snapshot', async () => {
    mocks.query.maybeSingle.mockResolvedValue({
      data: { user_id: 'user-1', updated_at: '2026-10-17T12:00:00.000Z', state: { products: [{ id: 1 }], monthlyGoal: 50000 } },
      error: null,
    });
    const { loadErpSnapshot } = await import('./remoteErpState');
    const result = await loadErpSnapshot('user-1');
    expect(result).toMatchObject({ ...emptySnapshot, products: [{ id: 1 }], monthlyGoal: 50000 });
  });

  it('rejects malformed arrays instead of treating corrupted data as empty', async () => {
    mocks.query.maybeSingle.mockResolvedValue({
      data: { user_id: 'user-1', updated_at: '2026-10-17T12:00:00.000Z', state: { ...emptySnapshot, products: 'not-an-array' } },
      error: null,
    });
    const { loadErpSnapshot } = await import('./remoteErpState');
    await expect(loadErpSnapshot('user-1')).rejects.toThrow(/products.*no es válido/);
  });

  it('rejects malformed optional finance arrays instead of silently dropping them', async () => {
    mocks.query.maybeSingle.mockResolvedValue({
      data: { user_id: 'user-1', updated_at: '2026-10-17T12:00:00.000Z', state: { ...emptySnapshot, cashMovements: 'invalid' } },
      error: null,
    });
    const { loadErpSnapshot } = await import('./remoteErpState');
    await expect(loadErpSnapshot('user-1')).rejects.toThrow(/cashMovements.*no es válido/);
  });

  it('rejects a snapshot that belongs to a different account', async () => {
    mocks.query.maybeSingle.mockResolvedValue({
      data: { user_id: 'other-user', updated_at: '2026-10-17T12:00:00.000Z', state: emptySnapshot },
      error: null,
    });
    const { loadErpSnapshot } = await import('./remoteErpState');
    await expect(loadErpSnapshot('user-1')).rejects.toThrow(/propietario/);
  });

  it('creates a first snapshot and then updates only the revision it loaded', async () => {
    const firstRevision = '2026-10-17T12:00:00.000Z';
    const secondRevision = '2026-10-17T12:00:01.000Z';
    mocks.query.maybeSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { updated_at: secondRevision }, error: null });
    mocks.query.single.mockResolvedValue({ data: { updated_at: firstRevision }, error: null });

    const { loadErpSnapshot, saveErpSnapshot } = await import('./remoteErpState');
    await loadErpSnapshot('user-1');
    await saveErpSnapshot('user-1', emptySnapshot);
    await saveErpSnapshot('user-1', { ...emptySnapshot, monthlyGoal: 50000 });

    expect(mocks.query.insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'user-1', state: emptySnapshot }));
    expect(mocks.query.update).toHaveBeenCalledWith(expect.objectContaining({ state: { ...emptySnapshot, monthlyGoal: 50000 } }));
    expect(mocks.query.eq).toHaveBeenCalledWith('updated_at', firstRevision);
  });

  it('writes updated document settings only to the authenticated account revision', async () => {
    const firstRevision='2026-10-17T12:00:00.000Z';
    const nextRevision='2026-10-17T12:00:01.000Z';
    const ownSettings={businessName:'Cuenta A',standardPrintFormat:{title:'Original A'}};
    const otherSettings={businessName:'Cuenta B',standardPrintFormat:{title:'Original B'}};
    mocks.query.maybeSingle
      .mockResolvedValueOnce({data:{user_id:'user-a',updated_at:firstRevision,state:{...emptySnapshot,settings:ownSettings}},error:null})
      .mockResolvedValueOnce({data:{updated_at:nextRevision},error:null})
      .mockResolvedValueOnce({data:{user_id:'user-b',updated_at:firstRevision,state:{...emptySnapshot,settings:otherSettings}},error:null});
    const {loadErpSnapshot,saveErpSnapshot}=await import('./remoteErpState');
    const own=await loadErpSnapshot('user-a');
    const settings={...own!.settings,standardPrintFormat:{...own!.settings!.standardPrintFormat,title:'Personalizado A'}} as NonNullable<typeof own>['settings'];
    await saveErpSnapshot('user-a',{...own!,settings});
    expect(mocks.query.eq).toHaveBeenCalledWith('user_id','user-a');
    expect(mocks.query.update).toHaveBeenCalledWith(expect.objectContaining({state:expect.objectContaining({settings})}));
    expect((await loadErpSnapshot('user-b'))?.settings).toEqual(otherSettings);
  });

  it('does not overwrite a cloud record created after the initial read', async () => {
    mocks.query.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    mocks.query.single.mockResolvedValue({ data: null, error: { code: '23505', message: 'duplicate key' } });
    const { loadErpSnapshot, saveErpSnapshot } = await import('./remoteErpState');
    await loadErpSnapshot('user-1');
    await expect(saveErpSnapshot('user-1', emptySnapshot)).rejects.toThrow(/otra sesión/);
    expect(mocks.query.insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'user-1' }));
  });

  it('reports a revision conflict rather than silently overwriting newer data', async () => {
    mocks.query.maybeSingle
      .mockResolvedValueOnce({ data: { user_id: 'user-1', updated_at: '2026-10-17T12:00:00.000Z', state: emptySnapshot }, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    const { loadErpSnapshot, saveErpSnapshot } = await import('./remoteErpState');
    await loadErpSnapshot('user-1');
    await expect(saveErpSnapshot('user-1', emptySnapshot)).rejects.toThrow(/cambios más recientes/);
    expect(mocks.query.update).toHaveBeenCalledWith(expect.objectContaining({ state: emptySnapshot }));
  });

  it('preserves cash closures, cash movements, and collection/payment transactions from the cloud snapshot', async () => {
    const finance = {
      cashClosures: [{ id: 101, date: '2026-10-18', expected: 500, counted: 490, difference: -10 }, {id:104,date:'2026-10-19',expected:200,counted:204.5,difference:4.5,cashCount:{bills:{'1':2,'2':1,'200':1},coins:0.5}}],
      cashMovements: [{ id: 102, type: 'Entrada', description: 'Aporte', amount: 200, category: 'Aporte', date: '2026-10-18' }],
      paymentTransactions: [{ id: 103, type: 'Cobro', accountId: 9, party: 'Cliente', amount: 75, date: '2026-10-18', paymentMethod: 'Efectivo' }],
    };
    mocks.query.maybeSingle.mockResolvedValue({
      data: {
        user_id: 'user-1',
        updated_at: '2026-10-18T12:00:00.000Z',
        state: { ...emptySnapshot, ...finance },
      },
      error: null,
    });
    const { loadErpSnapshot } = await import('./remoteErpState');
    const result = await loadErpSnapshot('user-1');
    expect(result).toMatchObject(finance);
  });
});

describe('quote revision safety', () => {
 beforeEach(() => {vi.resetModules();vi.clearAllMocks();chainQuery();});
 const oldRevision='2026-10-17T12:00:00.000Z';
 const newRevision='2026-10-17T12:00:01.000Z';
 const row=(updated_at:string)=>({user_id:'user-1',updated_at,state:emptySnapshot});
 it('rejects a remote change before quote save without advancing the local revision',async()=>{
  mocks.query.maybeSingle.mockResolvedValueOnce({data:row(oldRevision),error:null}).mockResolvedValueOnce({data:row(newRevision),error:null}).mockResolvedValueOnce({data:null,error:null});
  const {loadErpSnapshot,saveQuotesForUser,saveErpSnapshot}=await import('./remoteErpState');
  await loadErpSnapshot('user-1');
  await expect(saveQuotesForUser('user-1',[],emptySnapshot)).rejects.toThrow(/cambios más recientes/);
  expect(mocks.query.update).not.toHaveBeenCalled();
  await expect(saveErpSnapshot('user-1',emptySnapshot)).rejects.toThrow(/cambios más recientes/);
  expect(mocks.query.eq).toHaveBeenCalledWith('updated_at',oldRevision);
 });
 it('rejects a conflicting quote write instead of retrying over another session',async()=>{
  mocks.query.maybeSingle.mockResolvedValueOnce({data:row(oldRevision),error:null}).mockResolvedValueOnce({data:row(oldRevision),error:null}).mockResolvedValueOnce({data:null,error:null});
  const {loadErpSnapshot,saveQuotesForUser}=await import('./remoteErpState');
  await loadErpSnapshot('user-1');
  await expect(saveQuotesForUser('user-1',[],emptySnapshot)).rejects.toThrow(/cambios más recientes/);
  expect(mocks.query.update).toHaveBeenCalledTimes(1);
 });
 it('preserves the other snapshot fields during a quote-only update',async()=>{
  mocks.query.maybeSingle.mockResolvedValueOnce({data:row(oldRevision),error:null}).mockResolvedValueOnce({data:row(oldRevision),error:null}).mockResolvedValueOnce({data:{updated_at:newRevision},error:null});
  const {loadErpSnapshot,saveQuotesForUser}=await import('./remoteErpState');
  await loadErpSnapshot('user-1');
  await saveQuotesForUser('user-1',[],emptySnapshot);
  expect(mocks.query.update).toHaveBeenCalledWith(expect.objectContaining({state:{...emptySnapshot,quotes:[]}}));
 });
});

describe('catalog delta transport',()=>{
 const product=(id:number,stock:number)=>({id,stock,name:'Producto '+id} as import('../domain/types').Product);
 it('includes only changed existing products',async()=>{
  const {changedExistingProducts}=await import('./remoteErpState');
  const first=product(1,4),second=product(2,7);
  expect(changedExistingProducts([first,second],[{...first},{...second,stock:8}])).toEqual([{...second,stock:8}]);
 });
 it('compares cloned image-heavy products without losing image or nested metadata edits',async()=>{
  const {changedExistingProducts,snapshotFieldsEqual}=await import('./remoteErpState');
  const first={...product(1,4),imageUrl:'data:image/png;base64,'+'a'.repeat(500000),activeIngredients:['A']};
  const second=structuredClone(first);
  expect(changedExistingProducts([first],[second])).toEqual([]);
  expect(changedExistingProducts([first],[{...second,stock:3}])).toEqual([{...second,stock:3}]);
  expect(changedExistingProducts([first],[{...second,imageUrl:'data:image/png;base64,b'}])).toHaveLength(1);
  expect(changedExistingProducts([first],[{...second,activeIngredients:['B']}])).toHaveLength(1);
  expect(snapshotFieldsEqual({...emptySnapshot,products:[first]},{...emptySnapshot,products:[second]})).toBe(true);
 });
 it('falls back for inserted, deleted, reordered or duplicate product IDs',async()=>{
  const {changedExistingProducts}=await import('./remoteErpState');
  const a=product(1,4),b=product(2,7);
  expect(changedExistingProducts([a,b],[b,a])).toBeNull();
  expect(changedExistingProducts([a,b],[a])).toBeNull();
  expect(changedExistingProducts([a],[a,b])).toBeNull();
  expect(changedExistingProducts([a,a],[a,a])).toBeNull();
 });
 it('plans the same full patch and sends only the changed catalog rows',async()=>{
  const {planSharedSnapshotWrite,buildSnapshotPatch}=await import('./remoteErpState');
  const first={...product(1,4),imageUrl:'data:image/png;base64,'+'a'.repeat(10000)};
  const second=product(2,7);
  const before={...emptySnapshot,products:[first,second]};
  const next={...before,products:[{...first},{...second,stock:6}],fixedExpenses:100};
  const plan=planSharedSnapshotWrite(before,next);
  expect(plan.patch).toEqual(buildSnapshotPatch(before,next));
  expect(plan.changedProducts).toEqual([{...second,stock:6}]);
 });
 it('does not drop changes to product metadata or other snapshot fields',async()=>{
  const {planSharedSnapshotWrite,buildSnapshotPatch}=await import('./remoteErpState');
  const before={...emptySnapshot,products:[product(1,4)]};
  const unchanged={...before,products:structuredClone(before.products),fixedExpenses:90};
  expect(planSharedSnapshotWrite(before,unchanged)).toEqual({patch:{fixedExpenses:90},changedProducts:[]});
  const next={...before,products:[{...before.products[0],name:'Nuevo nombre'}],fixedExpenses:100};
  expect(planSharedSnapshotWrite(before,next).patch).toEqual(buildSnapshotPatch(before,next));
  expect(planSharedSnapshotWrite(before,next).changedProducts).toEqual(next.products);
 });
 it('uses the original full patch for catalog insertions and reordering',async()=>{
  const {planSharedSnapshotWrite,buildSnapshotPatch}=await import('./remoteErpState');
  const before={...emptySnapshot,products:[product(1,4),product(2,7)]};
  for(const products of [[...before.products,product(3,8)],[...before.products].reverse()]){
   const next={...before,products};
   expect(planSharedSnapshotWrite(before,next)).toEqual({patch:buildSnapshotPatch(before,next),changedProducts:null});
  }
 });
 it('recognizes confirmed snapshots without dropping unrelated changes',async()=>{
  const {snapshotFieldsEqual}=await import('./remoteErpState');
  const before={...emptySnapshot,products:[product(1,5)]};
  expect(snapshotFieldsEqual(before,{...before})).toBe(true);
  expect(snapshotFieldsEqual(before,{...before,products:[product(1,6)]})).toBe(false);
  expect(snapshotFieldsEqual(before,{...before,fixedExpenses:100})).toBe(false);
  expect(snapshotFieldsEqual(before,{...before,quotes:[]})).toBe(false);
 });
});

describe('safe synchronization recovery',()=>{
 beforeEach(()=>{vi.resetModules();vi.clearAllMocks();chainQuery();vi.stubEnv('VITE_FARMI_SHARED_INVENTORY','false');});
 it('verifies an unchanged revision without issuing a write',async()=>{
  const {loadErpSnapshot,recoveryRevision,verifyRecoveryRevision}=await import('./remoteErpState');
  const revision='2026-12-01T00:00:00Z';
  mocks.query.maybeSingle.mockResolvedValueOnce({data:{user_id:'recovery-test',updated_at:revision,state:emptySnapshot},error:null}).mockResolvedValueOnce({data:{user_id:'recovery-test',updated_at:revision},error:null});
  await loadErpSnapshot('recovery-test');
  expect(await verifyRecoveryRevision('recovery-test',recoveryRevision('recovery-test')!)).toBe(true);
  expect(mocks.query.update).not.toHaveBeenCalled();
  expect(mocks.query.insert).not.toHaveBeenCalled();
  vi.unstubAllEnvs();
 });
 it('does not adopt a newer revision after an uncertain write',async()=>{
  const {loadErpSnapshot,recoveryRevision,verifyRecoveryRevision}=await import('./remoteErpState');
  mocks.query.maybeSingle.mockResolvedValueOnce({data:{user_id:'recovery-test',updated_at:'2026-12-01T00:00:00Z',state:emptySnapshot},error:null}).mockResolvedValueOnce({data:{user_id:'recovery-test',updated_at:'2026-12-01T00:01:00Z'},error:null});
  await loadErpSnapshot('recovery-test');
  const expected=recoveryRevision('recovery-test')!;
  expect(await verifyRecoveryRevision('recovery-test',expected)).toBe(false);
  expect(recoveryRevision('recovery-test')).toBe(expected);
  vi.unstubAllEnvs();
 });
});

describe('POS sale delta integration',()=>{
 const sequence=7;
 const settings={documentNumbering:{factura:{prefix:'FAC-',nextNumber:sequence}}} as import('../domain/types').ErpSettings;
 const product={id:1,stock:4,name:'Producto',cost:10,retail:20,imageUrl:'data:image/png;base64,'+'a'.repeat(10000)} as import('../domain/types').Product;
 const sale:import('../domain/types').SaleRecord={id:100,type:'minorista',payment:'Efectivo',date:'2026-12-07T12:00:00Z',invoiceNumber:'FAC-00000007',total:20,cost:10,profit:10,discountTotal:0,taxTotal:0,items:[{productId:1,productName:'Producto',category:'Medicamentos',laboratory:'Prueba',qty:1,baseUnitsPerSale:1,unitCost:10,unitPrice:20,revenue:20,cost:10,profit:10,baseUnitPrice:20,discountPercent:0,taxPercent:0,discountAmount:0,taxAmount:0,lineTotal:20}],lotAllocations:[]};
 const movement={id:101,productId:1,quantity:1,stockBefore:4,stockAfter:3,type:'Venta',referenceId:100} as import('../domain/types').InventoryMovement;
 const baseline={...emptySnapshot,settings,products:[product]};
 const next={...baseline,settings:{...settings,documentNumbering:{...settings.documentNumbering!,factura:{prefix:'FAC-',nextNumber:8}}},products:[{...product,stock:3}],sales:[sale],inventoryMovements:[movement]};
 beforeEach(()=>{vi.resetModules();vi.clearAllMocks();vi.stubEnv('VITE_FARMI_SHARED_INVENTORY','true');});
 it('selects only the sale and its stock movements, never catalog photos',async()=>{
  const {planPosSaleDelta}=await import('./remoteErpState');
  expect(planPosSaleDelta(baseline,next,sale,sequence)).toEqual({sale,movements:[movement]});
  expect(planPosSaleDelta(baseline,{...next,fixedExpenses:100},sale,sequence)).toBeNull();
  expect(planPosSaleDelta(baseline,{...next,products:[{...product,stock:3,name:'Different'}]},sale,sequence)).toBeNull();
  expect(planPosSaleDelta({...baseline,fefoProductIds:[1]},next,sale,sequence)).toBeNull();
  expect(planPosSaleDelta(baseline,next,{...sale,payment:'Crédito'},sequence)).toBeNull();
  vi.unstubAllEnvs();
 });
 it('preserves append-only sales and stock history with a populated catalog',async()=>{
  const {planPosSaleDelta}=await import('./remoteErpState');
  try{
   const history=Array.from({length:2000},(_,i)=>({...sale,id:1000+i,invoiceNumber:'HIST-'+i}));
   const moves=Array.from({length:2000},(_,i)=>({...movement,id:2000+i,referenceId:1000+i}));
   const products=[product,...Array.from({length:1753},(_,i)=>({...product,id:i+2,name:'Synthetic '+i,imageUrl:undefined}))];
   const before={...baseline,products,sales:history,inventoryMovements:moves};
   const desired={...next,products:[{...product,stock:3},...products.slice(1)],sales:[...history,sale],inventoryMovements:[...moves,movement]};
   expect(planPosSaleDelta(before,structuredClone(desired),sale,sequence)).toEqual({sale,movements:[movement]});
   expect(planPosSaleDelta(before,{...desired,sales:[{...history[0],total:99},...desired.sales.slice(1)]},sale,sequence)).toBeNull();
   expect(planPosSaleDelta(before,{...desired,inventoryMovements:[...moves.slice(1),movement]},sale,sequence)).toBeNull();
   expect(planPosSaleDelta(before,{...desired,sales:[...history,{...sale,total:99}]},sale,sequence)).toBeNull();
   expect(planPosSaleDelta(before,{...desired,sales:[...history,sale,{...sale,id:101}]},sale,sequence)).toBeNull();
   expect(planPosSaleDelta(before,{...desired,inventoryMovements:[{...moves[0],quantity:2},...desired.inventoryMovements.slice(1)]},sale,sequence)).toBeNull();
   expect(planPosSaleDelta({...before,fefoProductIds:[2,1]},desired,sale,sequence)).toBeNull();
   const lot={productId:1} as import('../domain/types').InventoryLot;
   expect(planPosSaleDelta({...before,inventoryLots:[lot]},{...desired,inventoryLots:[lot]},sale,sequence)).toBeNull();
   const unrelatedLot={productId:2} as import('../domain/types').InventoryLot;
   expect(planPosSaleDelta({...before,inventoryLots:[unrelatedLot]},{...desired,inventoryLots:[unrelatedLot]},sale,sequence)).toEqual({sale,movements:[movement]});
  }finally{vi.unstubAllEnvs();}
 });
 it('uses the dedicated RPC and adopts confirmed revisions',async()=>{
  const {loadErpSnapshot,savePosSaleDelta,recoveryRevision}=await import('./remoteErpState');
  mocks.client.rpc.mockResolvedValueOnce({data:{state:baseline,inventory_revision:'inv1',personal_revision:'personal1'},error:null})
   .mockResolvedValueOnce({data:{inventory_revision:'inv2',personal_revision:'personal2'},error:null});
  const loaded=(await loadErpSnapshot('pos-fast'))!;
  const desired={...loaded,...next};
  await savePosSaleDelta('pos-fast',desired,sale,sequence);
  expect(mocks.client.rpc).toHaveBeenLastCalledWith('farmi_save_pos_sale_delta',{p_inventory_revision:'inv1',p_personal_revision:'personal1',p_sale:sale,p_movements:[movement]});
  expect(recoveryRevision('pos-fast')).toBe(JSON.stringify(['shared','inv2','personal2']));
  vi.unstubAllEnvs();
 });
 it('does not retry a conflict through the legacy save',async()=>{
  const {loadErpSnapshot,savePosSaleDelta}=await import('./remoteErpState');
  mocks.client.rpc.mockResolvedValueOnce({data:{state:baseline,inventory_revision:'inv1',personal_revision:'personal1'},error:null}).mockResolvedValueOnce({data:null,error:{code:'40001',message:'conflict'}});
  const loaded=(await loadErpSnapshot('pos-conflict'))!;
  await expect(savePosSaleDelta('pos-conflict',{...loaded,...next},sale,sequence)).rejects.toThrow(/Otra sesión/);
  expect(mocks.client.rpc).toHaveBeenCalledTimes(2);
  vi.unstubAllEnvs();
 });
});

it('reads compact inventory references without expanding photos and falls back only for a missing RPC',async()=>{
 vi.resetModules();vi.clearAllMocks();vi.stubEnv('VITE_FARMI_SHARED_INVENTORY','true');
 try{
 const {loadErpSnapshot}=await import('./remoteErpState');
 const state={...emptySnapshot,products:[{id:1,imageUrl:'farmi-image:v1:'+'a'.repeat(64)}]};
 mocks.client.rpc.mockResolvedValueOnce({data:{state,inventory_revision:'inv1',personal_revision:'own1'},error:null});
 expect((await loadErpSnapshot('compact-test'))?.products).toEqual(state.products);
 expect(mocks.client.rpc).toHaveBeenLastCalledWith('farmi_shared_inventory_read_compact');
 mocks.client.rpc.mockResolvedValueOnce({data:null,error:{code:'PGRST202',message:'Missing'}}).mockResolvedValueOnce({data:{state,inventory_revision:'inv2',personal_revision:'own2'},error:null});
 await loadErpSnapshot('compact-fallback');expect(mocks.client.rpc).toHaveBeenLastCalledWith('farmi_shared_inventory_read');
 mocks.client.rpc.mockResolvedValueOnce({data:null,error:{code:'42501',message:'Denied'}});
 await expect(loadErpSnapshot('compact-denied')).rejects.toThrow('Denied');expect(mocks.client.rpc).toHaveBeenCalledTimes(4);
 }finally{vi.unstubAllEnvs();}
});

describe('selective read integration and write barrier',()=>{
 const revision={inventory_revision:'selective-inv-1',personal_revision:'selective-own-1'};
 const sales=Array.from({length:251},(_,i)=>({id:i+1,invoiceNumber:'TEST-'+(i+1)} as import('../domain/types').SaleRecord));
 const {sales:_sales,purchases:_purchases,inventoryMovements:_movements,...coreState}=emptySnapshot;
 const core={...revision,complete:false,state:coreState,history_counts:{sales:251,purchases:0,inventoryMovements:0}};
 const page=(offset:number)=>({...revision,scope:'sales',offset,total:251,rows:sales.slice(offset,offset+250)});
 beforeEach(()=>{vi.resetModules();vi.clearAllMocks();vi.stubEnv('VITE_FARMI_SHARED_INVENTORY','true');vi.stubEnv('VITE_FARMI_SELECTIVE_READ','true');});
 it('never allows a write before every history page has been verified',async()=>{
  try{
   const {loadErpSnapshot,saveErpSnapshot,recoveryRevision}=await import('./remoteErpState');
   let release!:(value:unknown)=>void;
   const pending=new Promise(resolve=>{release=resolve;});
   mocks.client.rpc.mockResolvedValueOnce({data:core,error:null}).mockResolvedValueOnce({data:page(0),error:null}).mockReturnValueOnce(pending);
   const reading=loadErpSnapshot('selective-pending');
   await vi.waitFor(()=>expect(mocks.client.rpc).toHaveBeenCalledTimes(3));
   expect(recoveryRevision('selective-pending')).toBeNull();
   await expect(saveErpSnapshot('selective-pending',emptySnapshot)).rejects.toThrow(/No se ha cargado/);
   expect(mocks.client.rpc).toHaveBeenCalledTimes(3);
   release({data:page(250),error:null});
   const complete=(await reading)!;
   expect(complete.sales).toEqual(sales);
   expect(recoveryRevision('selective-pending')).toBe(JSON.stringify(['shared',revision.inventory_revision,revision.personal_revision]));
   mocks.client.rpc.mockResolvedValueOnce({data:{inventory_revision:'selective-inv-2',personal_revision:'selective-own-2'},error:null});
   await saveErpSnapshot('selective-pending',{...complete,monthlyGoal:120000});
   expect(mocks.client.rpc).toHaveBeenLastCalledWith('farmi_shared_inventory_commit',{p_inventory_revision:revision.inventory_revision,p_personal_revision:revision.personal_revision,p_patch:{monthlyGoal:120000}});
  }finally{vi.unstubAllEnvs();}
 });
 it('clears a previously writable baseline when a new selective read fails',async()=>{
  try{
   const {loadErpSnapshot,saveErpSnapshot,recoveryRevision}=await import('./remoteErpState');
   mocks.client.rpc.mockResolvedValueOnce({data:null,error:{code:'PGRST202',message:'Missing'}}).mockResolvedValueOnce({data:{...revision,state:emptySnapshot},error:null});
   await loadErpSnapshot('selective-conflict');
   expect(recoveryRevision('selective-conflict')).not.toBeNull();
   mocks.client.rpc.mockResolvedValueOnce({data:core,error:null}).mockResolvedValueOnce({data:page(0),error:null}).mockResolvedValueOnce({data:null,error:{code:'40001',message:'Snapshot revision conflict'}});
   await expect(loadErpSnapshot('selective-conflict')).rejects.toThrow('Snapshot revision conflict');
   expect(recoveryRevision('selective-conflict')).toBeNull();
   await expect(saveErpSnapshot('selective-conflict',emptySnapshot)).rejects.toThrow(/No se ha cargado/);
   expect(mocks.client.rpc).toHaveBeenCalledTimes(5);
  }finally{vi.unstubAllEnvs();}
 });
});

it('omits a deferred accounting ledger from ordinary writes and rejects accidental replacement',async()=>{
 vi.resetModules();vi.clearAllMocks();vi.stubEnv('VITE_FARMI_SHARED_INVENTORY','true');vi.stubEnv('VITE_FARMI_SELECTIVE_READ','true');vi.stubEnv('VITE_FARMI_DEFER_ACCOUNTING','true');
 try{
  const {loadErpSnapshot,saveErpSnapshot,hasDeferredAccounting}=await import('./remoteErpState');
  const revision={inventory_revision:'inv1',personal_revision:'own1'};
  const {sales,purchases,inventoryMovements,...state}=emptySnapshot;
  const core={...revision,complete:false,state,history_counts:{sales:0,purchases:0,inventoryMovements:0,accountingEntries:1}};
  mocks.client.rpc.mockResolvedValueOnce({data:core,error:null});
  const loaded=(await loadErpSnapshot('ledger',{deferAccounting:true}))!;
  expect(hasDeferredAccounting('ledger')).toBe(true);
  expect(loaded.accountingEntries).toBeUndefined();
  expect(mocks.client.rpc).toHaveBeenCalledTimes(1);
  await expect(saveErpSnapshot('ledger',{...loaded,accountingEntries:[]})).rejects.toThrow(/historial contable/);
  expect(mocks.client.rpc).toHaveBeenCalledTimes(1);
  mocks.client.rpc.mockResolvedValueOnce({data:{inventory_revision:'inv2',personal_revision:'own2'},error:null});
  await saveErpSnapshot('ledger',{...loaded,monthlyGoal:120000});
  expect(mocks.client.rpc).toHaveBeenLastCalledWith('farmi_shared_inventory_commit',{p_inventory_revision:'inv1',p_personal_revision:'own1',p_patch:{monthlyGoal:120000}});
  const revision2={inventory_revision:'inv2',personal_revision:'own2'};
  const entries=[{id:'TEST-LEDGER',lines:[]}];
  mocks.client.rpc.mockResolvedValueOnce({data:{...core,...revision2},error:null}).mockResolvedValueOnce({data:{...revision2,scope:'accountingEntries',offset:0,total:1,rows:entries},error:null});
  const full=await loadErpSnapshot('ledger');
  expect(full?.accountingEntries).toEqual(entries);
  expect(hasDeferredAccounting('ledger')).toBe(false);
 }finally{vi.unstubAllEnvs();}
});

describe('incremental purchase save integration',()=>{
 it.each(['success','missing','conflict','edited'] as const)('handles %s without losing historical rows',async scenario=>{
  vi.resetModules();vi.clearAllMocks();vi.stubEnv('VITE_FARMI_SHARED_INVENTORY','true');vi.stubEnv('VITE_FARMI_SELECTIVE_READ','false');vi.stubEnv('VITE_FARMI_INCREMENTAL_PURCHASE','true');
  try{
   const {loadErpSnapshot,savePurchaseDelta}=await import('./remoteErpState');
   const rev={inventory_revision:'inv1',personal_revision:'own1'};
   const old=Array.from({length:2500},(_,i)=>({id:i+1}));
   mocks.client.rpc.mockResolvedValueOnce({data:{...rev,state:{...emptySnapshot,products:[{id:1,stock:10}],purchases:old,purchaseCostHistory:old,inventoryMovements:old,lotKardex:[{id:'old-lot'}]}},error:null});
   const before=(await loadErpSnapshot('purchase-test'))!;
   const purchase={id:2501} as typeof before.purchases[number];
   const cost={id:2501} as NonNullable<typeof before.purchaseCostHistory>[number];
   const move={id:2501} as typeof before.inventoryMovements[number];
   const lotMove={id:'new-lot'} as NonNullable<typeof before.lotKardex>[number];
   const products=[{...before.products[0],stock:12}];
   const purchases=[purchase,...before.purchases];
   const next={...before,products,purchases,purchaseCostHistory:[cost,...before.purchaseCostHistory!],inventoryMovements:[...before.inventoryMovements,move],lotKardex:[...before.lotKardex!,lotMove]};
   if(scenario==='edited')next.purchaseCostHistory[1]={...next.purchaseCostHistory[1],unitCost:999};
   if(scenario==='missing')mocks.client.rpc.mockResolvedValueOnce({data:null,error:{code:'PGRST202',message:'Missing function'}});
   if(scenario==='conflict')mocks.client.rpc.mockResolvedValueOnce({data:null,error:{code:'40001',message:'Conflict'}});
   else mocks.client.rpc.mockResolvedValueOnce({data:{inventory_revision:'inv2',personal_revision:'own2'},error:null});
   if(scenario==='conflict')await expect(savePurchaseDelta('purchase-test',next)).rejects.toThrow(/Otra sesión/);
   else await savePurchaseDelta('purchase-test',next);
   const writes=mocks.client.rpc.mock.calls.slice(1);
   if(scenario!=='edited'){
    expect(writes[0]).toEqual(['farmi_candidate_purchase_incremental',{p_inventory_revision:'inv1',p_personal_revision:'own1',p_changed_products:products,p_patch:{},p_additions:{purchases:[purchase],purchaseCostHistory:[cost],inventoryMovements:[move],lotKardex:[lotMove]}}]);
    expect(writes).toHaveLength(scenario==='missing'?2:1);
   }
   if(scenario==='edited'||scenario==='missing'){
    expect(writes[writes.length-1]?.[0]).toBe('farmi_save_purchase_delta');
    expect(writes[writes.length-1]?.[1].p_patch.purchaseCostHistory).toEqual(next.purchaseCostHistory);
   }
   if(scenario==='success'){
    const fullBytes=new TextEncoder().encode(JSON.stringify({purchases:next.purchases,purchaseCostHistory:next.purchaseCostHistory,inventoryMovements:next.inventoryMovements,lotKardex:next.lotKardex})).length;
    const deltaBytes=new TextEncoder().encode(JSON.stringify(writes[0][1].p_additions)).length;
    console.log('FARMI_PURCHASE_RPC '+JSON.stringify({fullBytes,deltaBytes,oldRows:7501,newRows:4}));
   }
  }finally{vi.unstubAllEnvs();}
 });
});

it('does not download or replace deferred purchase costs until a verified module read',async()=>{
 vi.resetModules();vi.clearAllMocks();vi.stubEnv('VITE_FARMI_SHARED_INVENTORY','true');vi.stubEnv('VITE_FARMI_SELECTIVE_READ','true');vi.stubEnv('VITE_FARMI_DEFER_PURCHASE_COSTS','true');
 try{
  const {loadErpSnapshot,saveErpSnapshot,savePurchaseDelta,hasDeferredPurchaseCosts}=await import('./remoteErpState');
  const revision={inventory_revision:'inv1',personal_revision:'own1'};
  const {sales,purchases,inventoryMovements,...state}=emptySnapshot;
  const core={...revision,complete:false,state,history_counts:{sales:0,purchases:0,inventoryMovements:0,purchaseCostHistory:501}};
  const costs=Array.from({length:501},(_,i)=>({id:i+1,unitCost:10}));
  mocks.client.rpc.mockResolvedValueOnce({data:core,error:null});
  const loaded=(await loadErpSnapshot('costs',{deferPurchaseCosts:true}))!;
  expect(hasDeferredPurchaseCosts('costs')).toBe(true);
  expect(loaded.purchaseCostHistory).toBeUndefined();
  expect(mocks.client.rpc).toHaveBeenCalledTimes(1);
  await expect(saveErpSnapshot('costs',{...loaded,purchaseCostHistory:[]})).rejects.toThrow(/historial de costos/);
  await expect(savePurchaseDelta('costs',loaded)).rejects.toThrow(/historial de costos/);
  expect(mocks.client.rpc).toHaveBeenCalledTimes(1);
  mocks.client.rpc.mockResolvedValueOnce({data:{inventory_revision:'inv2',personal_revision:'own2'},error:null});
  await saveErpSnapshot('costs',{...loaded,monthlyGoal:120000});
  expect(mocks.client.rpc).toHaveBeenLastCalledWith('farmi_shared_inventory_commit',{p_inventory_revision:'inv1',p_personal_revision:'own1',p_patch:{monthlyGoal:120000}});
  const revision2={inventory_revision:'inv2',personal_revision:'own2'};
  mocks.client.rpc.mockResolvedValueOnce({data:{...core,...revision2},error:null});
  for(const offset of [0,250,500])mocks.client.rpc.mockResolvedValueOnce({data:{...revision2,scope:'purchaseCostHistory',offset,total:501,rows:costs.slice(offset,offset+250)},error:null});
  const full=await loadErpSnapshot('costs');
  expect(full?.purchaseCostHistory).toEqual(costs);
  expect(hasDeferredPurchaseCosts('costs')).toBe(false);
  console.log('FARMI_COST_HISTORY_DEFERRED '+JSON.stringify({rows:costs.length,bytes:new TextEncoder().encode(JSON.stringify(costs)).length}));
 }finally{vi.unstubAllEnvs();}
});

describe('candidate incremental revision check',()=>{
 it('observes external revisions without moving the confirmed baseline or saving',async()=>{
  vi.resetModules();vi.clearAllMocks();
  vi.stubEnv('VITE_FARMI_SHARED_INVENTORY','true');vi.stubEnv('VITE_FARMI_SYNC_CANDIDATE','true');vi.stubEnv('VITE_FARMI_SELECTIVE_READ','false');
  try{
   const {loadErpSnapshot,recoveryRevision,checkCandidateRemoteRevision}=await import('./remoteErpState');
   mocks.client.rpc.mockResolvedValueOnce({data:{state:emptySnapshot,inventory_revision:'inv1',personal_revision:'own1'},error:null});
   await loadErpSnapshot('poll-test');const baseline=recoveryRevision('poll-test')!;
   const result={data:{nodeKind:'local',authority:'local',inventory_revision:'inv2',personal_revision:'own1'},error:null};
   const abortSignal=vi.fn().mockResolvedValue(result);mocks.client.rpc.mockReturnValueOnce({abortSignal});
   expect(await checkCandidateRemoteRevision('poll-test',baseline)).toEqual({changed:true,authority:{nodeKind:'local',authority:'local'}});
   expect(recoveryRevision('poll-test')).toBe(baseline);expect(mocks.client.rpc).toHaveBeenCalledTimes(2);
   expect(await checkCandidateRemoteRevision('poll-test','stale')).toBeNull();expect(mocks.client.rpc).toHaveBeenCalledTimes(2);
  }finally{vi.unstubAllEnvs()}
 });
});

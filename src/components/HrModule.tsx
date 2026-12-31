import {FarmiSelect,FarmiInput,FarmiTextarea} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {OperationalSearch} from './OperationalSearch';
import {FinanceHistorySearch} from './FinanceHistorySearch';
import {FarmiFilterBar,FarmiFilterField} from './FarmiFilters';
import {directoryMatches} from '../services/directorySearch';
import {publishFloatingFeedback} from '../services/floatingAlerts';
import {FarmiTable} from './FarmiTable';
import {spanishTextProps} from '../services/spanishAccents';
import {ListPagination,useListPagination} from './ListPagination';
import { useMemo, useState, type FormEvent } from 'react';
import { Users, UserPlus, CalendarDays, Clock3, Pencil, Ban, Save, Check, X, Phone, Mail, FileText } from 'lucide-react';
import type { HrEmployee, HrAttendanceRecord, HrLeaveRequest } from '../domain/types';
import { supabase } from '../services/supabaseClient';
import { syncCandidateRequested,syncCandidateRpc } from '../services/syncCandidateRpc';
import { createHrSyncWriter } from '../services/hrSyncWriter';
import { useCallback, useEffect, useRef } from 'react';

type Setter<T> = (value:T|((current:T)=>T))=>void;
type Props = {
  employees:HrEmployee[];
  setEmployees:Setter<HrEmployee[]>;
  attendance:HrAttendanceRecord[];
  setAttendance:Setter<HrAttendanceRecord[]>;
  leaveRequests:HrLeaveRequest[];
  setLeaveRequests:Setter<HrLeaveRequest[]>;
  canWrite:boolean;
};
type EmployeeDraft = Omit<HrEmployee,'id'|'createdAt'|'updatedAt'>;
type Tab = 'personal'|'attendance'|'leave';

const pad=(value:number)=>String(value).padStart(2,'0');
const today=()=>{const d=new Date();return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());};
const makeId=(prefix:string)=>prefix+'-'+(typeof crypto!=='undefined'&&'randomUUID'in crypto?crypto.randomUUID():Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10));
const inclusiveDays=(start:string,end:string)=>{const a=start.split('-').map(Number),b=end.split('-').map(Number);if(a.length!==3||b.length!==3)return 0;return Math.max(0,Math.round((Date.UTC(b[0],b[1]-1,b[2])-Date.UTC(a[0],a[1]-1,a[2]))/86400000)+1);};
const formatDate=(value:string)=>{if(!value)return '—';const [y,m,d]=value.split('-').map(Number);return new Date(y,m-1,d).toLocaleDateString('es-HN',{day:'2-digit',month:'short',year:'numeric'});};
const blankEmployee=(employees:HrEmployee[]):EmployeeDraft=>{
  const next=employees.reduce((max,employee)=>Math.max(max,Number(employee.employeeCode.match(/(\d+)$/)?.[1]??0)),0)+1;
  return {employeeCode:'EMP-'+String(next).padStart(4,'0'),fullName:'',position:'',department:'',phone:'',email:'',hireDate:today(),contractType:'Permanente',status:'Activo',emergencyContact:'',notes:''};
};
const statusClass=(status:string)=>status.toLocaleLowerCase('es-HN').replace(/\s+/g,'-');

export function HrModule({canWrite:authorized,demoMode=false}:Pick<Props,'canWrite'>&{demoMode?:boolean}){

  const [employees,setEmployees]=useState<HrEmployee[]>([]);
  const [attendance,setAttendance]=useState<HrAttendanceRecord[]>([]);
  const [leaveRequests,setLeaveRequests]=useState<HrLeaveRequest[]>([]);
  const [ready,setReady]=useState(demoMode);
  const [saving,setSaving]=useState(false);
  const [syncError,setSyncError]=useState('');
  const writing=useRef(false);
  const writeSynchronizedHr=useMemo(()=>createHrSyncWriter(syncCandidateRpc),[]);
  const loadVersion=useRef(0);
  const canWrite=authorized&&ready&&!saving;
  const loadSharedRecords=useCallback(async()=>{
    if(demoMode||!supabase)return;
    const version=++loadVersion.current;
    const [employeeResult,attendanceResult,leaveResult]=await Promise.all([
      supabase.from('hr_employees').select('*').order('full_name'),
      supabase.from('hr_attendance').select('*').order('attendance_date',{ascending:false}),
      supabase.from('hr_leave_requests').select('*').order('requested_at',{ascending:false}),
    ]);
    const error=employeeResult.error??attendanceResult.error??leaveResult.error;
    if(version!==loadVersion.current)return;
    if(error){setReady(false);setSyncError('No se pudieron cargar los registros de RRHH. Verifica la conexión y los permisos.');return;}
    setReady(true);setSyncError('');
    setEmployees((employeeResult.data??[]).map(row=>({id:row.id,employeeCode:row.employee_code,fullName:row.full_name,position:row.position,department:row.department,phone:row.phone,email:row.email,hireDate:row.hire_date,contractType:row.contract_type,status:row.status,emergencyContact:row.emergency_contact,notes:row.notes,createdAt:row.created_at,updatedAt:row.updated_at} as HrEmployee)));
    setAttendance((attendanceResult.data??[]).map(row=>({id:row.id,employeeId:row.employee_id,date:row.attendance_date,status:row.status,checkIn:row.check_in??'',checkOut:row.check_out??'',notes:row.notes,createdAt:row.created_at,updatedAt:row.updated_at} as HrAttendanceRecord)));
    setLeaveRequests((leaveResult.data??[]).map(row=>({id:row.id,employeeId:row.employee_id,type:row.request_type,startDate:row.start_date,endDate:row.end_date,days:row.days,reason:row.reason,status:row.status,requestedAt:row.requested_at,reviewedAt:row.reviewed_at??undefined} as HrLeaveRequest)));
  },[demoMode]);
  useEffect(()=>{
    const client=supabase;
    if(demoMode||!client)return;
    void loadSharedRecords();
    const channel=client.channel('farmi-hr-shared-records')
      .on('postgres_changes',{event:'*',schema:'public',table:'hr_employees'},()=>void loadSharedRecords())
      .on('postgres_changes',{event:'*',schema:'public',table:'hr_attendance'},()=>void loadSharedRecords())
      .on('postgres_changes',{event:'*',schema:'public',table:'hr_leave_requests'},()=>void loadSharedRecords())
      .subscribe();
    const refresh=()=>{if(document.visibilityState==='visible')void loadSharedRecords();};
    window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);
    return()=>{window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);void client.removeChannel(channel);};
  },[loadSharedRecords]);
  // Commit a single record and update the screen only after server confirmation.
  // Keep demo data isolated in memory; never write it to the shared HR tables.
  const persist=async(operation:()=>PromiseLike<{error:unknown}>,apply:()=>void):Promise<boolean>=>{
    if(!canWrite||writing.current)return false;
    writing.current=true;setSaving(true);setSyncError('');
    try{
      if(!demoMode){
        const result=await operation();
        if(result.error)throw result.error;
      }
      ++loadVersion.current;
      if(!demoMode&&syncCandidateRequested())await loadSharedRecords();else apply();
      publishFloatingFeedback(demoMode?'info':'success',demoMode?'Registro de prueba actualizado':'Registro de RRHH guardado',demoMode?'Cambios locales de demostración.':'El servidor confirmó el guardado.');
      return true;
    }catch(error){
      const detail=error&&typeof error==='object'&&'message' in error?String(error.message):'';
      setSyncError(syncCandidateRequested()&&detail?detail:'No se confirmó el guardado de RRHH. Los cambios no se muestran como guardados. Intenta nuevamente.');
      return false;
    }finally{writing.current=false;setSaving(false);}
  };
  const persistEmployee=(item:HrEmployee,editing=false,expectedUpdatedAt:string|null=null)=>persist(
    async()=>{
      if(!supabase)throw new Error('Sin conexión');
      const row={id:item.id,employee_code:item.employeeCode,full_name:item.fullName,position:item.position,department:item.department,phone:item.phone,email:item.email,hire_date:item.hireDate,contract_type:item.contractType,status:item.status,emergency_contact:item.emergencyContact,notes:item.notes,created_at:item.createdAt,updated_at:item.updatedAt};
      if(syncCandidateRequested())return writeSynchronizedHr('employee',row,expectedUpdatedAt);
      return editing?await supabase.from('hr_employees').update(row).eq('id',item.id).select('id').single():await supabase.from('hr_employees').insert(row).select('id').single();
    },
    ()=>setEmployees(current=>editing?current.map(old=>old.id===item.id?item:old):[item,...current])
  );
  const persistAttendance=(item:HrAttendanceRecord,expectedUpdatedAt:string|null)=>persist(
    async()=>{
      if(!supabase)throw new Error('Sin conexión');
      const row={id:item.id,employee_id:item.employeeId,attendance_date:item.date,status:item.status,check_in:item.checkIn||null,check_out:item.checkOut||null,notes:item.notes,created_at:item.createdAt,updated_at:item.updatedAt};
      if(syncCandidateRequested())return writeSynchronizedHr('attendance',row,expectedUpdatedAt);
      return await supabase.from('hr_attendance').upsert(row,{onConflict:'employee_id,attendance_date'}).select('id').single();
    },
    ()=>setAttendance(current=>[item,...current.filter(old=>old.employeeId!==item.employeeId||old.date!==item.date)])
  );
  const persistLeave=(item:HrLeaveRequest,review=false)=>persist(
    async()=>{
      if(!supabase)throw new Error('Sin conexión');
      if(syncCandidateRequested())return review?writeSynchronizedHr('leave.review',{id:item.id,status:item.status,reviewed_at:item.reviewedAt},null):writeSynchronizedHr('leave.create',{id:item.id,employee_id:item.employeeId,request_type:item.type,start_date:item.startDate,end_date:item.endDate,days:item.days,reason:item.reason,status:item.status,requested_at:item.requestedAt,reviewed_at:item.reviewedAt??null},null);
      if(review)return await supabase.from('hr_leave_requests').update({status:item.status,reviewed_at:item.reviewedAt}).eq('id',item.id).eq('status','Pendiente').select('id').single();
      return await supabase.from('hr_leave_requests').insert({id:item.id,employee_id:item.employeeId,request_type:item.type,start_date:item.startDate,end_date:item.endDate,days:item.days,reason:item.reason,status:item.status,requested_at:item.requestedAt,reviewed_at:item.reviewedAt??null}).select('id').single();
    },
    ()=>setLeaveRequests(current=>review?current.map(old=>old.id===item.id?item:old):[item,...current])
  );

  const [tab,setTab]=useState<Tab>('personal');
  const [query,setQuery]=useState('');
  const [attendanceQuery,setAttendanceQuery]=useState('');
  const [leaveQuery,setLeaveQuery]=useState('');
  const [employeeFilter,setEmployeeFilter]=useState<'Todos'|'Activo'|'Inactivo'>('Todos');
  const [editingEmployee,setEditingEmployee]=useState<HrEmployee|null>(null);
  const [employeeDraft,setEmployeeDraft]=useState<EmployeeDraft>(()=>blankEmployee(employees));
  const [employeeModalOpen,setEmployeeModalOpen]=useState(false);
  const [employeeError,setEmployeeError]=useState('');
  const [attendanceDate,setAttendanceDate]=useState(today());
  const [attendanceEmployeeId,setAttendanceEmployeeId]=useState('');
  const [attendanceStatus,setAttendanceStatus]=useState<HrAttendanceRecord['status']>('Presente');
  const [checkIn,setCheckIn]=useState('08:00');
  const [checkOut,setCheckOut]=useState('17:00');
  const [attendanceNotes,setAttendanceNotes]=useState('');
  const [attendanceNotice,setAttendanceNotice]=useState('');
  const [leaveModalOpen,setLeaveModalOpen]=useState(false);
  const [leaveEmployeeId,setLeaveEmployeeId]=useState('');
  const [leaveType,setLeaveType]=useState<HrLeaveRequest['type']>('Vacaciones');
  const [leaveStart,setLeaveStart]=useState(today());
  const [leaveEnd,setLeaveEnd]=useState(today());
  const [leaveReason,setLeaveReason]=useState('');
  const [leaveError,setLeaveError]=useState('');
  const [leaveFilter,setLeaveFilter]=useState<'Todos'|'Pendiente'|'Aprobado'|'Rechazado'>('Todos');

  const activeEmployees=useMemo(()=>employees.filter(employee=>employee.status==='Activo'),[employees]);
  const selectedDateAttendance=useMemo(()=>attendance.filter(item=>item.date===attendanceDate),[attendance,attendanceDate]);
  const employeeById=useMemo(()=>new Map(employees.map(employee=>[employee.id,employee])),[employees]);
  const filteredEmployees=useMemo(()=>employees.filter(employee=>(employeeFilter==='Todos'||employee.status===employeeFilter)&&directoryMatches([employee.employeeCode,employee.fullName,employee.position,employee.department,employee.phone,employee.email],query)).sort((a,b)=>a.fullName.localeCompare(b.fullName,'es')),[employees,employeeFilter,query]);
  const filteredAttendance=useMemo(()=>selectedDateAttendance.filter(item=>{const employee=employeeById.get(item.employeeId);return directoryMatches([employee?.employeeCode,employee?.fullName,item.status,item.notes],attendanceQuery)}),[selectedDateAttendance,employeeById,attendanceQuery]);
  const filteredLeaves=useMemo(()=>leaveRequests.filter(item=>{const employee=employeeById.get(item.employeeId);return (leaveFilter==='Todos'||item.status===leaveFilter)&&directoryMatches([employee?.employeeCode,employee?.fullName,item.type,item.startDate,item.endDate,item.reason],leaveQuery)}).sort((a,b)=>b.requestedAt.localeCompare(a.requestedAt)),[leaveRequests,leaveFilter,employeeById,leaveQuery]);
 const employeePage=useListPagination(filteredEmployees,JSON.stringify([query,employeeFilter]));
 const attendancePage=useListPagination(filteredAttendance,JSON.stringify([attendanceDate,attendanceQuery]));
 const leavePage=useListPagination(filteredLeaves,JSON.stringify([leaveFilter,leaveQuery]));
  const openNewEmployee=()=>{setEditingEmployee(null);setEmployeeDraft(blankEmployee(employees));setEmployeeError('');setEmployeeModalOpen(true);};
  const openEditEmployee=(employee:HrEmployee)=>{setEditingEmployee(employee);const {id,createdAt,updatedAt,...draft}=employee;void id;void createdAt;void updatedAt;setEmployeeDraft({...draft});setEmployeeError('');setEmployeeModalOpen(true);};
  const saveEmployee=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    const fullName=employeeDraft.fullName.trim(),code=employeeDraft.employeeCode.trim().toUpperCase();
    if(!fullName||!code||!employeeDraft.position.trim()||!employeeDraft.hireDate){setEmployeeError('Completa el nombre, código, puesto y fecha de ingreso.');return;}
    if(employees.some(employee=>employee.id!==editingEmployee?.id&&employee.employeeCode.toLocaleLowerCase()===code.toLocaleLowerCase())){setEmployeeError('Ese código de colaborador ya está registrado.');return;}
    const now=new Date().toISOString();
    const item:HrEmployee={...employeeDraft,id:editingEmployee?.id??makeId('emp'),employeeCode:code,fullName,position:employeeDraft.position.trim(),department:employeeDraft.department.trim(),phone:employeeDraft.phone.trim(),email:employeeDraft.email.trim(),emergencyContact:employeeDraft.emergencyContact.trim(),notes:employeeDraft.notes.trim(),createdAt:editingEmployee?.createdAt??now,updatedAt:now};
    if(await persistEmployee(item,!!editingEmployee,editingEmployee?.updatedAt??null))setEmployeeModalOpen(false);
  };
  const deleteEmployee=async(employee:HrEmployee)=>{
    if(!canWrite||!window.confirm('¿Desactivar el expediente de '+employee.fullName+'? Se conservará el historial de asistencia y permisos.'))return;
    await persistEmployee({...employee,status:'Inactivo',updatedAt:new Date().toISOString()},true,employee.updatedAt);
  };
  const saveAttendance=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    if(!attendanceEmployeeId){setAttendanceNotice('Selecciona un colaborador.');return;}
    const existing=attendance.find(item=>item.employeeId===attendanceEmployeeId&&item.date===attendanceDate);
    const now=new Date().toISOString();
    const record:HrAttendanceRecord={id:existing?.id??makeId('att'),employeeId:attendanceEmployeeId,date:attendanceDate,status:attendanceStatus,checkIn:attendanceStatus==='Ausente'||attendanceStatus==='Permiso'||attendanceStatus==='Vacaciones'?'':checkIn,checkOut:attendanceStatus==='Ausente'||attendanceStatus==='Permiso'||attendanceStatus==='Vacaciones'?'':checkOut,notes:attendanceNotes.trim(),createdAt:existing?.createdAt??now,updatedAt:now};
    if(!await persistAttendance(record,existing?.updatedAt??null))return;
    setAttendanceNotice('');
    setAttendanceNotes('');
  };
  const createLeave=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    const days=inclusiveDays(leaveStart,leaveEnd);
    if(!leaveEmployeeId){setLeaveError('Selecciona un colaborador.');return;}
    if(!leaveStart||!leaveEnd||days<1){setLeaveError('Verifica las fechas del permiso.');return;}
    const duplicate=leaveRequests.some(item=>item.employeeId===leaveEmployeeId&&item.status!=='Rechazado'&&leaveStart<=item.endDate&&leaveEnd>=item.startDate);
    if(duplicate){setLeaveError('Ya existe una solicitud pendiente o aprobada que se cruza con ese período.');return;}
    if(!await persistLeave({id:makeId('leave'),employeeId:leaveEmployeeId,type:leaveType,startDate:leaveStart,endDate:leaveEnd,days,reason:leaveReason.trim(),status:'Pendiente',requestedAt:new Date().toISOString()}))return;
    setLeaveModalOpen(false);setLeaveError('');setLeaveReason('');
  };
  const reviewLeave=async(item:HrLeaveRequest,status:'Aprobado'|'Rechazado')=>{
    if(status==='Aprobado'){
      const overlaps=leaveRequests.some(other=>other.id!==item.id&&other.employeeId===item.employeeId&&other.status==='Aprobado'&&item.startDate<=other.endDate&&item.endDate>=other.startDate);
      if(overlaps){window.alert('No se puede aprobar: existe otro permiso aprobado para ese colaborador en las mismas fechas.');return;}
    }
    await persistLeave({...item,status,reviewedAt:new Date().toISOString()},true);
  };

  const presentCount=selectedDateAttendance.filter(item=>item.status==='Presente'||item.status==='Tardanza').length;
  const pendingCount=leaveRequests.filter(item=>item.status==='Pendiente').length;
  const attendanceSummary=activeEmployees.length?Math.round(presentCount/activeEmployees.length*100):0;

  return <div className="content hr-page">
    <div className="hr-metrics">
      <article className="card hr-metric"><span className="hr-metric-icon"><Users size={18}/></span><div><small>Colaboradores activos</small><strong>{activeEmployees.length}</strong><span>{employees.length} expedientes registrados</span></div></article>
      <article className="card hr-metric"><span className="hr-metric-icon"><Clock3 size={18}/></span><div><small>Asistencia del día seleccionado</small><strong>{presentCount}/{activeEmployees.length}</strong><span>{attendanceSummary}% con asistencia marcada</span></div></article>
      <article className="card hr-metric"><span className="hr-metric-icon"><CalendarDays size={18}/></span><div><small>Solicitudes pendientes</small><strong>{pendingCount}</strong><span>Vacaciones y permisos por revisar</span></div></article>
    </div>
    <div className="hr-tabs farmi-section-navigation" role="tablist" aria-label="Secciones de Recursos Humanos">
      <button type="button" role="tab" aria-selected={tab==='personal'} className={tab==='personal'?'active':''} onClick={()=>setTab('personal')}><Users size={16}/> Personal</button>
      <button type="button" role="tab" aria-selected={tab==='attendance'} className={tab==='attendance'?'active':''} onClick={()=>setTab('attendance')}><Clock3 size={16}/> Asistencia</button>
      <button type="button" role="tab" aria-selected={tab==='leave'} className={tab==='leave'?'active':''} onClick={()=>setTab('leave')}><CalendarDays size={16}/> Permisos y vacaciones{pendingCount>0&&<span className="hr-tab-count farmi-button-count">{pendingCount}</span>}</button>
    </div>
    {syncError&&<p className="form-error" role="alert">{syncError}</p>}
    {saving&&<p role="status">Confirmando guardado de RRHH…</p>}
    {!canWrite&&!saving&&<div className="settings-hint hr-sync-hint"><FileText size={16}/> {!authorized?'Tu usuario tiene acceso de solo lectura.':!ready?'Los registros aún no están disponibles para edición.':'Edición temporalmente no disponible.'}</div>}
    {tab==='personal'&&<section className="card hr-panel">
      <div className="hr-panel-heading"><div><h3>Directorio de colaboradores</h3><p data-farmi-description="">Expedientes laborales básicos y datos de contacto.</p></div><FarmiButton variant="primary" type="button" className="primary" onClick={openNewEmployee} disabled={!canWrite}><UserPlus size={16}/> Nuevo colaborador</FarmiButton></div>
      <div className="farmi-finance-history-search"><OperationalSearch className="search" label="Buscar colaboradores" clearLabel="Limpiar búsqueda de colaboradores" placeholder="Buscar por nombre, código, puesto o área..." value={query} onChange={setQuery}/><span className="count" role="status">{filteredEmployees.length} de {employees.length} colaboradores</span></div><FarmiFilterBar label="Filtros de colaboradores"><FarmiFilterField label="Estado del colaborador" icon="status"><FarmiSelect value={employeeFilter} onChange={event=>setEmployeeFilter(event.target.value as typeof employeeFilter)}><option>Todos</option><option>Activo</option><option>Inactivo</option></FarmiSelect></FarmiFilterField><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{setQuery('');setEmployeeFilter('Todos');}}>Limpiar filtros</FarmiButton></FarmiFilterBar>
      <ListPagination {...employeePage} position="top"/>{filteredEmployees.length===0?<div className="hr-empty"><Users size={30}/><strong>{employees.length?'No hay coincidencias':'Aún no hay colaboradores registrados'}</strong><span>{employees.length?'Prueba con otro nombre, código o área.':'Registra el primer expediente para comenzar a utilizar RRHH.'}</span></div>:<div className="hr-table-wrap"><FarmiTable className="hr-table"><thead><tr><th>Colaborador</th><th>Puesto / área</th><th>Ingreso</th><th>Contrato</th><th>Estado</th><th>Contacto</th><th/></tr></thead><tbody>{employeePage.rows.map(employee=><tr key={employee.id}><td><div className="hr-person-cell"><span className="hr-avatar">{employee.fullName.split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase()}</span><span><strong>{employee.fullName}</strong><small>{employee.employeeCode}</small></span></div></td><td><strong>{employee.position}</strong><small>{employee.department||'Sin área asignada'}</small></td><td>{formatDate(employee.hireDate)}</td><td>{employee.contractType}</td><td><span className={'hr-status '+statusClass(employee.status)}>{employee.status}</span></td><td><span className="hr-contact">{employee.phone&&<span><Phone size={13}/>{employee.phone}</span>}{employee.email&&<span><Mail size={13}/>{employee.email}</span>}{!employee.phone&&!employee.email&&'—'}</span></td><td><div className="hr-row-actions"><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" title="Editar expediente" aria-label={'Editar '+employee.fullName} onClick={()=>openEditEmployee(employee)} disabled={!canWrite}><Pencil size={15}/></FarmiButton><FarmiButton variant="danger" size="icon" type="button" className="icon-btn hr-delete-btn" title="Desactivar expediente" aria-label={'Desactivar '+employee.fullName} onClick={()=>deleteEmployee(employee)} disabled={!canWrite||employee.status==='Inactivo'}><Ban size={16}/></FarmiButton></div></td></tr>)}</tbody></FarmiTable></div>}<ListPagination {...employeePage} position="bottom"/>
      <p className="hr-footnote">Los expedientes de RRHH no crean cuentas de usuario ni modifican los permisos de acceso a FARMI.</p>
    </section>}
    {tab==='attendance'&&<section className="card hr-panel">
      <div className="hr-panel-heading"><div><h3>Control de asistencia</h3><p data-farmi-description="">Registra la jornada por colaborador y fecha.</p></div><label className="hr-date-filter">Fecha de control<FarmiInput type="date" value={attendanceDate} onChange={event=>{setAttendanceDate(event.target.value);setAttendanceNotice('');}}/></label></div>
      <form className="hr-attendance-form" onSubmit={saveAttendance}>
        <label>Colaborador<FarmiSelect value={attendanceEmployeeId} onChange={event=>setAttendanceEmployeeId(event.target.value)} required><option value="">Seleccionar colaborador</option>{activeEmployees.map(employee=><option key={employee.id} value={employee.id}>{employee.employeeCode} · {employee.fullName}</option>)}</FarmiSelect></label>
        <label>Estado<FarmiSelect value={attendanceStatus} onChange={event=>setAttendanceStatus(event.target.value as HrAttendanceRecord['status'])}><option>Presente</option><option>Tardanza</option><option>Ausente</option><option>Permiso</option><option>Vacaciones</option></FarmiSelect></label>
        <label>Entrada<FarmiInput type="time" value={checkIn} disabled={['Ausente','Permiso','Vacaciones'].includes(attendanceStatus)} onChange={event=>setCheckIn(event.target.value)}/></label>
        <label>Salida<FarmiInput type="time" value={checkOut} disabled={['Ausente','Permiso','Vacaciones'].includes(attendanceStatus)} onChange={event=>setCheckOut(event.target.value)}/></label>
        <label className="hr-attendance-notes">Observación<FarmiInput value={attendanceNotes} {...spanishTextProps(value=>setAttendanceNotes(value))} placeholder="Observación opcional"/></label>
        <FarmiButton variant="primary" type="submit" className="primary" disabled={!canWrite||activeEmployees.length===0}><Check size={15}/> Guardar asistencia</FarmiButton>
      </form>
      {attendanceNotice&&<p className="hr-inline-notice" role="status">{attendanceNotice}</p>}
      <div className="hr-list-heading"><strong>Registros del {formatDate(attendanceDate)}</strong></div><FinanceHistorySearch label="Buscar asistencia" placeholder="Colaborador, código, estado u observación..." query={attendanceQuery} onChange={setAttendanceQuery} count={filteredAttendance.length} total={selectedDateAttendance.length}/>
      <ListPagination {...attendancePage} position="top"/>{filteredAttendance.length===0?<div className="hr-empty compact"><Clock3 size={25}/><span>{selectedDateAttendance.length?'No hay registros que coincidan con la búsqueda.':'No hay asistencia registrada para esta fecha.'}</span></div>:<div className="hr-table-wrap"><FarmiTable className="hr-table"><thead><tr><th>Colaborador</th><th>Estado</th><th>Entrada</th><th>Salida</th><th>Observación</th></tr></thead><tbody>{attendancePage.rows.map(item=>{const employee=employeeById.get(item.employeeId);return <tr key={item.id}><td><strong>{employee?.fullName??'Colaborador eliminado'}</strong><small>{employee?.employeeCode??''}</small></td><td><span className={'hr-status '+statusClass(item.status)}>{item.status}</span></td><td>{item.checkIn||'—'}</td><td>{item.checkOut||'—'}</td><td>{item.notes||'—'}</td></tr>;})}</tbody></FarmiTable></div>}<ListPagination {...attendancePage} position="bottom"/>
      <p className="hr-footnote">La asistencia se captura manualmente. Este registro no realiza descuentos ni cálculos de jornada o planilla.</p>
    </section>}
    {tab==='leave'&&<section className="card hr-panel">
      <div className="hr-panel-heading"><div><h3>Solicitudes de permisos y vacaciones</h3><p data-farmi-description="">Registra solicitudes y controla su aprobación.</p></div><FarmiButton variant="primary" type="button" className="primary" onClick={()=>{setLeaveEmployeeId(activeEmployees[0]?.id??'');setLeaveStart(today());setLeaveEnd(today());setLeaveError('');setLeaveModalOpen(true);}} disabled={!canWrite||activeEmployees.length===0}><CalendarDays size={16}/> Nueva solicitud</FarmiButton></div>
      <FinanceHistorySearch label="Buscar permisos y vacaciones" placeholder="Colaborador, tipo, fecha o motivo..." query={leaveQuery} onChange={setLeaveQuery} count={filteredLeaves.length} total={leaveRequests.length}/><FarmiFilterBar label="Filtros de solicitudes"><FarmiFilterField label="Estado de solicitud" icon="status"><FarmiSelect value={leaveFilter} onChange={event=>setLeaveFilter(event.target.value as typeof leaveFilter)}><option>Todos</option><option>Pendiente</option><option>Aprobado</option><option>Rechazado</option></FarmiSelect></FarmiFilterField><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{setLeaveQuery('');setLeaveFilter('Todos');}}>Limpiar filtros</FarmiButton></FarmiFilterBar>
      <ListPagination {...leavePage} position="top"/>{filteredLeaves.length===0?<div className="hr-empty"><CalendarDays size={30}/><strong>{leaveRequests.length?'No hay solicitudes que coincidan con los filtros.':'No hay solicitudes para mostrar'}</strong></div>:<div className="hr-leave-list">{leavePage.rows.map(item=><article className="hr-leave-row" key={item.id}><div className="hr-leave-icon"><CalendarDays size={19}/></div><div className="hr-leave-main"><strong>{employeeById.get(item.employeeId)?.fullName??'Colaborador eliminado'} · {item.type}</strong><span>{formatDate(item.startDate)} – {formatDate(item.endDate)} · {item.days} día(s) calendario</span>{item.reason&&<small>{item.reason}</small>}</div><span className={'hr-status '+statusClass(item.status)}>{item.status}</span>{item.status==='Pendiente'&&<div className="hr-row-actions"><FarmiButton variant="secondary" type="button" className="secondary hr-approve-btn" onClick={()=>reviewLeave(item,'Aprobado')} disabled={!canWrite}><Check size={14}/> Aprobar</FarmiButton><FarmiButton variant="danger" type="button" className="secondary hr-reject-btn" onClick={()=>reviewLeave(item,'Rechazado')} disabled={!canWrite}><X size={14}/> Rechazar</FarmiButton></div>}</article>)}</div>}<ListPagination {...leavePage} position="bottom"/>
    </section>}
    {employeeModalOpen&&<div className="modal-backdrop hr-modal-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setEmployeeModalOpen(false);}}><section className="modal hr-employee-modal" role="dialog" aria-modal="true" aria-labelledby="hr-employee-title"><div className="modal-head"><div><h2 id="hr-employee-title">{editingEmployee?'Editar colaborador':'Nuevo colaborador'}</h2><p data-farmi-description="">Completa los datos básicos del expediente laboral.</p></div><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" aria-label="Cerrar" onClick={()=>setEmployeeModalOpen(false)}><X size={18}/></FarmiButton></div>
      <form onSubmit={saveEmployee}><div className="hr-form-grid">
        <label>Código de colaborador<FarmiInput value={employeeDraft.employeeCode} onChange={event=>setEmployeeDraft(current=>({...current,employeeCode:event.target.value}))} maxLength={24} required/></label>
        <label>Nombre completo *<FarmiInput autoFocus value={employeeDraft.fullName} onChange={event=>setEmployeeDraft(current=>({...current,fullName:event.target.value}))} maxLength={140} required/></label>
        <label>Puesto *<FarmiInput value={employeeDraft.position} onChange={event=>setEmployeeDraft(current=>({...current,position:event.target.value}))} maxLength={100} placeholder="Ej. Auxiliar de farmacia" required/></label>
        <label>Departamento / área<FarmiInput value={employeeDraft.department} onChange={event=>setEmployeeDraft(current=>({...current,department:event.target.value}))} maxLength={80} placeholder="Ej. Ventas, Compras, Administración"/></label>
        <label>Fecha de ingreso<FarmiInput type="date" value={employeeDraft.hireDate} onChange={event=>setEmployeeDraft(current=>({...current,hireDate:event.target.value}))} required/></label>
        <label>Tipo de contrato<FarmiSelect value={employeeDraft.contractType} onChange={event=>setEmployeeDraft(current=>({...current,contractType:event.target.value as HrEmployee['contractType']}))}><option>Permanente</option><option>Temporal</option><option>Por servicios</option></FarmiSelect></label>
        <label>Teléfono<FarmiInput value={employeeDraft.phone} onChange={event=>setEmployeeDraft(current=>({...current,phone:event.target.value}))} maxLength={40} placeholder="Teléfono de contacto"/></label>
        <label>Correo electrónico<FarmiInput type="email" value={employeeDraft.email} onChange={event=>setEmployeeDraft(current=>({...current,email:event.target.value}))} maxLength={160} placeholder="colaborador@correo.com"/></label>
        <label>Contacto de emergencia<FarmiInput value={employeeDraft.emergencyContact} onChange={event=>setEmployeeDraft(current=>({...current,emergencyContact:event.target.value}))} maxLength={120} placeholder="Nombre y teléfono"/></label>
        <label>Estado<FarmiSelect value={employeeDraft.status} onChange={event=>setEmployeeDraft(current=>({...current,status:event.target.value as HrEmployee['status']}))}><option>Activo</option><option>Inactivo</option></FarmiSelect></label>
        <label className="hr-form-full">Notas internas<FarmiTextarea rows={3} value={employeeDraft.notes} {...spanishTextProps(value=>setEmployeeDraft(current=>({...current,notes:value})))} maxLength={1200} placeholder="Observaciones laborales generales (no incluir datos médicos ni contraseñas)."/></label>
      </div>{employeeError&&<p className="form-error" role="alert">{employeeError}</p>}<div className="modal-actions"><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>setEmployeeModalOpen(false)}>Cancelar</FarmiButton><FarmiButton variant="primary" type="submit" className="primary" data-farmi-enter-default="true" disabled={!canWrite}><Save size={16}/> Guardar expediente</FarmiButton></div></form>
    </section></div>}
    {leaveModalOpen&&<div className="modal-backdrop hr-modal-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setLeaveModalOpen(false);}}><section className="modal hr-leave-modal" role="dialog" aria-modal="true" aria-labelledby="hr-leave-title"><div className="modal-head"><div><h2 id="hr-leave-title">Nueva solicitud</h2><p data-farmi-description="">Registra una solicitud para revisión del responsable.</p></div><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" aria-label="Cerrar" onClick={()=>setLeaveModalOpen(false)}><X size={18}/></FarmiButton></div>
      <form onSubmit={createLeave}><div className="hr-form-grid">
        <label className="hr-form-full">Colaborador<FarmiSelect value={leaveEmployeeId} onChange={event=>setLeaveEmployeeId(event.target.value)} required><option value="">Seleccionar colaborador</option>{activeEmployees.map(employee=><option key={employee.id} value={employee.id}>{employee.employeeCode} · {employee.fullName}</option>)}</FarmiSelect></label>
        <label>Tipo de solicitud<FarmiSelect value={leaveType} onChange={event=>setLeaveType(event.target.value as HrLeaveRequest['type'])}><option>Vacaciones</option><option>Permiso personal</option><option>Asunto familiar</option><option>Otro</option></FarmiSelect></label>
        <label>Inicio<FarmiInput type="date" value={leaveStart} onChange={event=>setLeaveStart(event.target.value)} required/></label>
        <label>Fin<FarmiInput type="date" min={leaveStart} value={leaveEnd} onChange={event=>setLeaveEnd(event.target.value)} required/></label>
        <div className="hr-days-preview"><small>Duración solicitada</small><strong>{inclusiveDays(leaveStart,leaveEnd)} día(s) calendario</strong></div>
        <label className="hr-form-full">Motivo / nota opcional<FarmiTextarea rows={3} value={leaveReason} {...spanishTextProps(value=>setLeaveReason(value))} maxLength={600} placeholder="Información breve para evaluar la solicitud."/></label>
      </div>{leaveError&&<p className="form-error" role="alert">{leaveError}</p>}<div className="modal-actions"><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>setLeaveModalOpen(false)}>Cancelar</FarmiButton><FarmiButton variant="primary" type="submit" className="primary" data-farmi-enter-default="true" disabled={!canWrite}><Check size={16}/> Registrar solicitud</FarmiButton></div></form>
    </section></div>}
  </div>;
}

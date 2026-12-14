# Windows Task Scheduler registration, current user only. Explicit opt-in; no password stored.
[CmdletBinding()]
param(
 [ValidateSet('Preview','Install','Status','Remove')][string]$Action='Status',
 [ValidatePattern('^(?:[01]\d|2[0-3]):[0-5]\d$')][string]$At='18:00',
 [string]$PgBin=$env:FARMI_PG_BIN,
 [string]$NodeExe,
 [switch]$Desktop
)
$ErrorActionPreference='Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Windows requerido.' }
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
if ($sid -notmatch '^S-1-\d+(?:-\d+)+$') { throw 'No se pudo determinar el usuario.' }
$taskName="FarmiNativePilot-Backup-v1-$sid"
$marker='FARMI_NATIVE_PILOT_BACKUP_V1'
$taskPath='\'
function Assert-OwnedTask($task) {
 if ($null -eq $task) { return }
 $principal=$task.Principal.UserId
 if ($principal -ne $sid) {
  try { $principal=([Security.Principal.NTAccount]$principal).Translate([Security.Principal.SecurityIdentifier]).Value } catch { throw 'No se reconoce el propietario de la tarea.' }
 }
 if ($task.Description -ne $marker -or $principal -ne $sid -or $task.TaskName -ne $taskName -or $task.TaskPath -ne $taskPath) { throw 'Existe una tarea no reconocida; no se modifica.' }
}
function Find-Task {
 $tasks=@(Get-ScheduledTask -TaskPath $taskPath -ErrorAction Stop | Where-Object { $_.TaskName -eq $taskName })
 if ($tasks.Count -gt 1) { throw 'Identificador de tarea ambiguo.' }
 if ($tasks.Count -eq 1) { Assert-OwnedTask $tasks[0]; return $tasks[0] }
 return $null
}
if ($Action -eq 'Status' -or $Action -eq 'Remove') {
 $task=Find-Task
 if ($null -eq $task) { if ($Desktop) { Write-Output 'FARMI_BACKUP_NOT_REGISTERED' } else { Write-Output 'Respaldo programado no instalado.' }; return }
 if ($Action -eq 'Remove') {
  if ($task.State -eq 'Running') { throw 'Hay un respaldo en ejecución; no se retira la tarea.' }
  Unregister-ScheduledTask -TaskName $taskName -TaskPath $taskPath -Confirm:$false -ErrorAction Stop
  Write-Output 'Tarea retirada. Los respaldos permanecen intactos.'; return
 }
 $info=Get-ScheduledTaskInfo -TaskName $taskName -TaskPath $taskPath
 if ($Desktop) {
  $state=[string]$task.State
  if ($state -eq 'Disabled') { Write-Output 'FARMI_BACKUP_DISABLED' }
  elseif ($state -eq 'Running') { Write-Output 'FARMI_BACKUP_RUNNING' }
  elseif ($state -eq 'Ready' -or $state -eq 'Queued') { Write-Output 'FARMI_BACKUP_REGISTERED' }
  else { Write-Output 'FARMI_BACKUP_UNKNOWN' }
  Write-Output ('FARMI_BACKUP_RESULT='+$info.LastTaskResult)
  return
 }
 [pscustomobject]@{TaskName=$taskName;State=$task.State;LastRun=$info.LastRunTime;LastResult=$info.LastTaskResult;NextRun=$info.NextRunTime}
 return
}
$node=$NodeExe
if ([string]::IsNullOrWhiteSpace($node)) { $node=(Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source }
$launcher=Join-Path $PSScriptRoot 'launcher.mjs'
$working=Split-Path -Parent $PSScriptRoot
$homeDir=Join-Path $env:LOCALAPPDATA 'DIFARMAS-FarmiNativePilot-v1'
if ([string]::IsNullOrWhiteSpace($PgBin)) { $PgBin=Join-Path $env:ProgramFiles 'PostgreSQL\17\bin' }
function Safe-Path([string]$path) {
 if (-not [IO.Path]::IsPathRooted($path) -or $path -match '["%\r\n]' ) { throw 'Ruta de tarea no admitida.' }
 $full=[IO.Path]::GetFullPath($path).TrimEnd('\')
 if ($full -match '["%\r\n]') { throw 'Ruta de tarea no admitida.' }
 return $full
}
$node=Safe-Path $node; $launcher=Safe-Path $launcher; $working=Safe-Path $working; $PgBin=Safe-Path $PgBin; $homeDir=Safe-Path $homeDir
foreach ($file in @($node,$launcher,(Join-Path $PgBin 'pg_dump.exe'),(Join-Path $PgBin 'pg_restore.exe'),(Join-Path $homeDir 'installation.json'))) {
 if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw 'Instalacion local o binarios requeridos no encontrados.' }
}
# No cloud credentials, shell command, or database password in task arguments.
$argsText='"'+$launcher+'" backup-scheduled "'+$PgBin+'" "'+$homeDir+'"'
function Escape-Xml([string]$value) { [Security.SecurityElement]::Escape($value) }
$cmd=Escape-Xml $node; $argsXml=Escape-Xml $argsText; $dir=Escape-Xml $working
$boundary=(Get-Date -Format 'yyyy-MM-dd')+'T'+$At+':00'
$xml=@"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
 <RegistrationInfo><Description>$marker</Description></RegistrationInfo>
 <Triggers>
  <CalendarTrigger><Repetition><Interval>PT1H</Interval><Duration>P1D</Duration><StopAtDurationEnd>false</StopAtDurationEnd></Repetition><StartBoundary>$boundary</StartBoundary><Enabled>true</Enabled><ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay></CalendarTrigger>
  <LogonTrigger><Enabled>true</Enabled><UserId>$sid</UserId></LogonTrigger>
 </Triggers>
 <Principals><Principal id="LocalUser"><UserId>$sid</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
 <Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable><RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable><Enabled>true</Enabled><WakeToRun>false</WakeToRun><ExecutionTimeLimit>PT30M</ExecutionTimeLimit><RestartOnFailure><Interval>PT30M</Interval><Count>3</Count></RestartOnFailure></Settings>
 <Actions Context="LocalUser"><Exec><Command>$cmd</Command><Arguments>$argsXml</Arguments><WorkingDirectory>$dir</WorkingDirectory></Exec></Actions>
</Task>
"@
if ($Action -eq 'Preview') { Write-Output $xml; return }
$existing=Find-Task
if ($null -ne $existing) {
 if ($existing.State -eq 'Running') { throw 'Hay un respaldo en ejecución; no se cambia la tarea.' }
 Register-ScheduledTask -TaskName $taskName -TaskPath $taskPath -Xml $xml -Force -ErrorAction Stop | Out-Null
} else {
 Register-ScheduledTask -TaskName $taskName -TaskPath $taskPath -Xml $xml -ErrorAction Stop | Out-Null
}
$registered=Find-Task
if ($null -eq $registered) { throw 'No se pudo confirmar la tarea registrada.' }
Write-Output "Respaldo diario programado ($At, hora local de Windows). Se ejecuta con el usuario conectado; reintentos durante el dia."

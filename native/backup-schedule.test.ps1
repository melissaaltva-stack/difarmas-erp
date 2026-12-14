# Synthetic CI only: inspect XML; never register a task on the runner.
$ErrorActionPreference='Stop'
$node=(Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
[xml]$xml=(& (Join-Path $PSScriptRoot 'backup-schedule.ps1') -Action Preview -At '18:00' -NodeExe $node | Out-String)
$ns=New-Object System.Xml.XmlNamespaceManager($xml.NameTable)
$ns.AddNamespace('t','http://schemas.microsoft.com/windows/2004/02/mit/task')
function Expect([string]$path,[string]$expected) {
 $node=$xml.SelectSingleNode($path,$ns)
 if ($null -eq $node -or $node.InnerText -ne $expected) { throw "Configuracion de tarea inesperada: $path" }
}
Expect '//t:CalendarTrigger/t:Repetition/t:Interval' 'PT1H'
Expect '//t:CalendarTrigger/t:Repetition/t:Duration' 'P1D'
Expect '//t:CalendarTrigger/t:ScheduleByDay/t:DaysInterval' '1'
Expect '//t:Settings/t:StartWhenAvailable' 'true'
Expect '//t:Settings/t:MultipleInstancesPolicy' 'IgnoreNew'
Expect '//t:Principal/t:LogonType' 'InteractiveToken'
Expect '//t:Principal/t:RunLevel' 'LeastPrivilege'
Expect '//t:Settings/t:WakeToRun' 'false'
Expect '//t:Exec/t:Command' ([IO.Path]::GetFullPath($node))
$argNode=$xml.SelectSingleNode('//t:Exec/t:Arguments',$ns)
if ($null -eq $argNode -or $argNode.InnerText -notmatch '" backup-scheduled ".*" ".*"$') { throw 'Comando de respaldo no reconocido.' }
$logon=$xml.SelectSingleNode('//t:LogonTrigger/t:UserId',$ns)
$principal=$xml.SelectSingleNode('//t:Principal/t:UserId',$ns)
if ($null -eq $logon -or $null -eq $principal -or $logon.InnerText -ne $principal.InnerText) { throw 'Usuario de tarea distinto.' }
Write-Output 'XML de programacion verificado; no se registro ninguna tarea.'

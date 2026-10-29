# Test de fumée du socle : lancement, instance unique, mémoire au repos (cahier des charges §4 : < 150 Mo).
param([string]$Exe = "$PSScriptRoot\..\src-tauri\target\release\promptshot.exe")
$ErrorActionPreference = 'Stop'
Get-Process promptshot -ErrorAction SilentlyContinue | Stop-Process -Force
$p = Start-Process $Exe -PassThru
Start-Sleep -Seconds 6
# 2e lancement : doit se fermer seul (instance unique) et laisser la 1re vivante.
$p2 = Start-Process $Exe -PassThru
Start-Sleep -Seconds 3
$alive = Get-Process -Id $p.Id -ErrorAction SilentlyContinue
$second = Get-Process -Id $p2.Id -ErrorAction SilentlyContinue
# Mémoire : processus principal + processus WebView2 qu'il a lancés (descendants).
function Desc($id) { Get-CimInstance Win32_Process -Filter "ParentProcessId=$id" | ForEach-Object { $_.ProcessId; Desc $_.ProcessId } }
$ids = @($p.Id) + @(Desc $p.Id)
$ws = (Get-Process -Id $ids -ErrorAction SilentlyContinue | Measure-Object -Property WorkingSet64 -Sum).Sum
$priv = (Get-Process -Id $ids -ErrorAction SilentlyContinue | Measure-Object -Property PrivateMemorySize64 -Sum).Sum
$r = [ordered]@{
  instance_principale_vivante = [bool]$alive
  seconde_instance_fermee     = -not $second
  processus                   = $ids.Count
  memoire_ws_mo               = [math]::Round($ws / 1MB)
  memoire_privee_mo           = [math]::Round($priv / 1MB)
}
$r | ConvertTo-Json
Stop-Process -Id $p.Id -Force

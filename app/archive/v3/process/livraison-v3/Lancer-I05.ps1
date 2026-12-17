# Lanceur local du candidat QA prive I05. Aucun argument de capture.
$ErrorActionPreference = 'Stop'
try {
    $app = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
    $exe = Join-Path $app 'tests\out\v3-integrated-05\cargo-target\release\promptshot.exe'
    $expected = '6698f1ac33e995aaabad38594bb292e0f546c5c9a3aaa4cececfb092ed83b32e'
    if (!(Test-Path -LiteralPath $exe -PathType Leaf)) { throw "Candidat absent : $exe" }
    if ((Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected) { throw 'SHA256 incorrect : lancement refuse. Ne pas remplacer le candidat.' }
    Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class I05Namespace {
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern IntPtr OpenMutex(uint access, bool inherit, string name);
 [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, string name);
}
'@
    $identifier = 'dev.promptshot.qa.v3.integrated05.32cfc377a81d4bb9ab4377bb7ca0eb5b'
    $mutex = [I05Namespace]::OpenMutex(0x100000, $false, "$identifier-sim")
    $mutexError = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
    if ($mutex -ne [IntPtr]::Zero) { [void][I05Namespace]::CloseHandle($mutex); throw 'Une session I05 est deja ouverte. Quittez-la par son menu tray avant de relancer.' }
    if ($mutexError -ne 2) { throw "Namespace prive non verifiable (Win32 $mutexError). Aucun lancement." }
    if ([I05Namespace]::FindWindow("$identifier-sic", "$identifier-siw") -ne [IntPtr]::Zero) { throw 'Une session I05 possede deja le namespace prive. Aucun lancement.' }
    $parent = Join-Path $app 'tests\out\v3-user-launch-i05\sessions'
    [void][IO.Directory]::CreateDirectory($parent)
    $leaf = Join-Path $parent ((Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N'))
    [void][IO.Directory]::CreateDirectory($leaf)
    foreach ($name in @('trace','config','exports','private-temp')) { [void][IO.Directory]::CreateDirectory((Join-Path $leaf $name)) }
    $config = Join-Path $leaf 'config'
    $settings = [ordered]@{version=1;theme='dark';quickAccessSeconds=0;areaShortcut='Ctrl+Alt+Shift+F24';launchAtStartup=$false;timerSeconds=30;showMagnifier=$true;showCrosshair=$true;saveDirectory=(Join-Path $leaf 'exports')}
    $utf8 = New-Object Text.UTF8Encoding($false)
    [IO.File]::WriteAllText((Join-Path $config 'settings.json'), ($settings | ConvertTo-Json), $utf8)
    $si = New-Object Diagnostics.ProcessStartInfo
    $si.FileName = $exe
    $si.WorkingDirectory = $leaf
    $si.UseShellExecute = $false
    foreach ($key in @($si.EnvironmentVariables.Keys)) {
        if ($key -like 'PROMPTSHOT_*' -or $key -like 'WEBVIEW2_*') { $si.EnvironmentVariables.Remove($key) }
    }
    $si.EnvironmentVariables['PROMPTSHOT_TEST_OUT'] = Join-Path $leaf 'trace'
    $si.EnvironmentVariables['PROMPTSHOT_CONFIG_DIR'] = $config
    $si.EnvironmentVariables['TEMP'] = Join-Path $leaf 'private-temp'
    $si.EnvironmentVariables['TMP'] = Join-Path $leaf 'private-temp'
    Write-Host 'PromptShot I05 : candidat QA prive, pas une installation personnelle.'
    Write-Host 'Aucune capture automatique. Essai uniquement sur contenu synthetique non confidentiel.'
    Write-Host 'Menu icone PromptShot pres de l horloge (eventuellement sous ^) : Reglages / Historique.'
    Write-Host 'Pour sortir : fermer/sauvegarder les editeurs puis Quitter PromptShot dans ce menu.'
    Write-Host "Dossier neuf : $leaf"
    $process = [Diagnostics.Process]::Start($si)
    $receipt = [ordered]@{candidate=$exe;sha256=$expected;identifier=$identifier;pid=$process.Id;startedUtc=$process.StartTime.ToUniversalTime().ToString('o');session=$leaf;trace=$si.EnvironmentVariables['PROMPTSHOT_TEST_OUT'];config=$config;captureArguments=@();cdp=$false}
    [IO.File]::WriteAllText((Join-Path $leaf 'launch.json'), ($receipt | ConvertTo-Json -Depth 4), $utf8)
    $process.WaitForExit()
    $code = $process.ExitCode
    [IO.File]::WriteAllText((Join-Path $leaf 'exit.json'), (@{pid=$process.Id;exitCode=$code;observedUtc=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json), $utf8)
    if ($code -ne 0) { throw "Candidat termine avec code $code. Preuves : $leaf" }
    Write-Host 'Session terminee naturellement (code 0).'
    exit 0
} catch {
    Write-Host ("ERREUR I05 : " + $_.Exception.Message) -ForegroundColor Red
    exit 1
}

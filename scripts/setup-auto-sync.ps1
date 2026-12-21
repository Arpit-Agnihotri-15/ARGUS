param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$name = 'ARGUS main sync'
if ($Remove) {
    Unregister-ScheduledTask -TaskName $name -Confirm:$false
    return
}
$node = (Get-Command node.exe).Source
$gitDir = git -C $root rev-parse --absolute-git-dir
if ($LASTEXITCODE) { throw 'Run from a Git clone' }
# Pin the reviewed sync code outside the checkout until explicitly reinstalled.
$local = Join-Path $gitDir 'argus-runner'
New-Item -ItemType Directory -Path $local -Force | Out-Null
Copy-Item "$PSScriptRoot\sync.mjs","$PSScriptRoot\package.mjs","$PSScriptRoot\silent-sync.js" -Destination $local
# Windows Script Host starts Node without a console and returns its exit code.
$hostPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
if (!(Test-Path -LiteralPath $hostPath)) { throw 'Windows Script Host is required for silent sync' }
$arguments = '//B //NoLogo "{0}\silent-sync.js" "{1}" "{0}\sync.mjs"' -f $local, $node
$action = New-ScheduledTaskAction -Execute $hostPath -Argument $arguments -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 15)
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force

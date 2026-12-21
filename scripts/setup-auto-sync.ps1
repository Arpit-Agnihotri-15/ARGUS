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
Copy-Item "$PSScriptRoot\sync.mjs","$PSScriptRoot\package.mjs" -Destination $local
$action = New-ScheduledTaskAction -Execute $node -Argument ('"' + $local + '\sync.mjs"') -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 15)
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force

$ErrorActionPreference = 'Stop'
Push-Location (Split-Path $PSScriptRoot)
try {
    node "$PSScriptRoot\sync.mjs"
    if ($LASTEXITCODE) { throw 'ARGUS sync failed. See .git/argus-sync.log' }
} finally { Pop-Location }

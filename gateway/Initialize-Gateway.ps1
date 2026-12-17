# One-time preparation only. Does not start a container, alter a firewall, or
# change Windows Remote Desktop or Tailscale settings.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ViewerOrigin,
    [string]$PreviewOrigin = ""
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Get-CleanOrigin([string]$Value) {
    $Value = $Value.Trim().ToLowerInvariant()
    if ($Value.EndsWith('/')) { $Value = $Value.Substring(0, $Value.Length - 1) }
    $dns = '[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?'
    if ($Value -cnotmatch ("\Ahttps://(" + $dns + "\.)+" + $dns + "\z")) {
        throw 'Enter a single exact https:// hostname without a path, wildcard, or port.'
    }
    return $Value
}

function Random-Bytes([int]$Length) {
    $buf = New-Object byte[] $Length
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($buf) } finally { $rng.Dispose() }
    return ,$buf
}

function Hex([byte[]]$Bytes) {
    return [System.BitConverter]::ToString($Bytes).Replace('-', '').ToLowerInvariant()
}

$ViewerOrigin = Get-CleanOrigin $ViewerOrigin
if ($PreviewOrigin) {
    $PreviewOrigin = Get-CleanOrigin $PreviewOrigin
    if (-not $PreviewOrigin.EndsWith('.chatgpt.site')) {
        throw 'PreviewOrigin must be a single assigned ChatGPT Site HTTPS origin.'
    }
}

$tail = Get-Command tailscale.exe -CommandType Application -ErrorAction SilentlyContinue
if ($tail) { $tailPath = $tail.Source }
else { $tailPath = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe' }
if (-not (Test-Path -LiteralPath $tailPath)) { throw 'Install Tailscale on this Windows PC and sign in first.' }
$status = (& $tailPath status --json | Out-String)
if ($LASTEXITCODE -ne 0) { throw 'Start Tailscale, connect this PC to the tailnet, then retry.' }
$state = $status | ConvertFrom-Json
if ($state.BackendState -ne 'Running' -or -not $state.Self -or -not $state.Self.DNSName) {
    throw 'Connect this Windows PC to your tailnet and enable MagicDNS first.'
}
$gatewayHost = ([string]$state.Self.DNSName).TrimEnd('.').ToLowerInvariant()
if ($gatewayHost -cnotmatch '\A[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.ts\.net\z') {
    throw 'Could not verify this PC has a private Tailscale Serve hostname.'
}

$envFile = Join-Path $PSScriptRoot '.env'
$secretDir = Join-Path $PSScriptRoot 'secrets'
if ((Test-Path -LiteralPath $envFile) -or (Test-Path -LiteralPath $secretDir)) {
    throw 'This gateway already has local configuration or secrets. Existing files were not changed.'
}
$stage = Join-Path $PSScriptRoot ('.private-pc-bootstrap-' + [Guid]::NewGuid().ToString('n'))
$stagedSecrets = Join-Path $stage 'secrets'
New-Item -ItemType Directory -Path $stagedSecrets | Out-Null

# Official Guacamole JDBC hash: SHA-256(password + uppercase salt hex).
# Keep the actual owner password off disk; store only the verifier and salt.
$ownerPass = Hex (Random-Bytes 32)
$ownerSalt = Hex (Random-Bytes 32)
$sha = [System.Security.Cryptography.SHA256]::Create()
try {
    $ownerHash = Hex ($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($ownerPass + $ownerSalt.ToUpperInvariant())))
} finally { $sha.Dispose() }

$paths = @{
    postgres_password = (Hex (Random-Bytes 32))
    guacamole_db_password = (Hex (Random-Bytes 32))
    owner_salt = $ownerSalt
    owner_hash = $ownerHash
}
foreach ($key in $paths.Keys) {
    [System.IO.File]::WriteAllText((Join-Path $stagedSecrets $key), $paths[$key], [System.Text.Encoding]::ASCII)
}
$stagedEnv = Join-Path $stage '.env'
[System.IO.File]::WriteAllText(
    $stagedEnv,
    "GATEWAY_HOST=$gatewayHost`nVIEWER_ORIGIN=$ViewerOrigin`nPREVIEW_ORIGIN=$PreviewOrigin`n",
    [System.Text.Encoding]::ASCII
)
Move-Item -LiteralPath $stagedSecrets -Destination $secretDir
Move-Item -LiteralPath $stagedEnv -Destination $envFile
Remove-Item -LiteralPath $stage

Write-Host ''
Write-Host 'Save this one-time gateway password in a password manager. It will not be printed again.'
Write-Host 'Gateway username: pc-owner'
Write-Host "Gateway password: $ownerPass"
Write-Host ''
Write-Host 'After securing Windows Remote Desktop and tailnet access, run:'
Write-Host '  docker compose up -d'
Write-Host '  tailscale serve --bg 38480'
Write-Host "Viewer URL: https://$gatewayHost/"

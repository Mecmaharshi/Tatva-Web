<#
.SYNOPSIS
Creates the app's PostgreSQL role, database and test database, and writes backend\.env.

.DESCRIPTION
Run once:
    powershell -ExecutionPolicy Bypass -File scripts\create-database.ps1

It asks for the password of a PostgreSQL superuser (default: postgres). That password is used
for this run only and is not stored. The new role gets a random password, which is written to
backend\.env along with both database URLs.
#>
param(
    [string]$Name = "tatvaweb",
    [string]$SuperUser = "postgres",
    [int]$Port = 5432,
    [string]$PgBin = "C:\Program Files\PostgreSQL\18\bin",
    [string]$EnvFile = (Join-Path $PSScriptRoot "..\backend\.env")
)

$ErrorActionPreference = "Stop"

if ($Name -notmatch '^[a-z][a-z0-9_]*$') { throw "-Name must be lowercase letters, digits and underscores." }
$EnvFile = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($EnvFile)
if (Test-Path $EnvFile) { throw "$EnvFile already exists, so nothing was changed. Delete it first to set up the databases again." }
$psql = Join-Path $PgBin "psql.exe"
if (-not (Test-Path $psql)) { throw "psql.exe not found in $PgBin. Pass the right folder with -PgBin." }

$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$rolePassword = -join ($bytes | ForEach-Object { $_.ToString("x2") })

$secret = Read-Host "Password for PostgreSQL user '$SuperUser'" -AsSecureString
$env:PGPASSWORD = [System.Net.NetworkCredential]::new("", $secret).Password
try {
    $sql = @"
CREATE ROLE $Name LOGIN PASSWORD '$rolePassword';
CREATE DATABASE $Name OWNER $Name;
CREATE DATABASE ${Name}_test OWNER $Name;
"@
    $sql | & $psql -h 127.0.0.1 -p $Port -U $SuperUser -d postgres -v ON_ERROR_STOP=1 -q -f -
    if ($LASTEXITCODE -ne 0) {
        throw "psql failed (exit code $LASTEXITCODE), and $EnvFile was not written. Check whether the role or databases were created before running this again."
    }
}
finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}

$base = "postgresql+psycopg://${Name}:$rolePassword@127.0.0.1:$Port"
$content = "# Written by scripts/create-database.ps1. Keep it private: it holds the database password.`n" +
    "APP_DATABASE_URL=$base/$Name`n" +
    "APP_TEST_DATABASE_URL=$base/${Name}_test`n"
[System.IO.File]::WriteAllText($EnvFile, $content)  # UTF-8 without a byte order mark
Write-Host "Created role $Name and databases $Name and ${Name}_test, and wrote $EnvFile."

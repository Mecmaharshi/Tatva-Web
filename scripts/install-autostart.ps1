<#
.SYNOPSIS
Starts the server at Windows login (ADR 0002), or stops doing so with -Remove.

.DESCRIPTION
Creates a shortcut in your Startup folder that runs `pythonw -m app.serve` from backend\, with no
console window. No administrator rights are needed. The server listens on http://127.0.0.1:8765
and logs to backend\logs\server.log.

    powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
    powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1 -Remove
#>
param(
    [switch]$Remove,
    [string]$StartupDir = [Environment]::GetFolderPath("Startup")
)

$ErrorActionPreference = "Stop"
$shortcut = Join-Path $StartupDir "Personal web app server.lnk"

if ($Remove) {
    if (Test-Path $shortcut) { Remove-Item $shortcut; Write-Host "Removed $shortcut." }
    else { Write-Host "There was no shortcut at $shortcut." }
    return
}

$backend = (Resolve-Path (Join-Path $PSScriptRoot "..\backend")).Path
$pythonw = Join-Path $backend ".venv\Scripts\pythonw.exe"
if (-not (Test-Path $pythonw)) { throw "No virtual environment at backend\.venv. Set up the backend first (see README.md)." }

$link = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)
$link.TargetPath = $pythonw
$link.Arguments = "-m app.serve"
$link.WorkingDirectory = $backend
$link.Description = "Personal web app server on http://127.0.0.1:8765"
$link.Save()
Write-Host "Created $shortcut. The server starts at your next login; to start it now, open that shortcut."

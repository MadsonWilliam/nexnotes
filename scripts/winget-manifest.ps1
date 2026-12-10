<#
.SYNOPSIS
  Gera o manifesto do winget (MadsonWilliam.NexNotes) para uma versão publicada.

.DESCRIPTION
  Calcula o SHA-256 do instalador, monta os 3 arquivos (version, defaultLocale,
  installer; ManifestVersion 1.28.0) em winget/manifests/m/MadsonWilliam/NexNotes/<versão>
  e roda `winget validate`. Não envia nada: o envio ao microsoft/winget-pkgs só
  acontece com o ok do dono (D-072).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/winget-manifest.ps1 -Version 1.0.0
#>
param(
  [Parameter(Mandatory = $true)][string]$Version,
  # Local copy of the SAME installer that is in the release (its hash goes in the manifest).
  [string]$Installer = '',
  [string]$License = 'Proprietary'
)
$ErrorActionPreference = 'Stop'
# $PSScriptRoot is empty in parameter defaults on Windows PowerShell 5.1: resolve here.
if (-not $Installer) {
  $Installer = Join-Path $PSScriptRoot "..\src-tauri\target\release\bundle\nsis\NexNotes_${Version}_x64-setup.exe"
}
$id = 'MadsonWilliam.NexNotes'
$mv = '1.28.0'
$file = "NexNotes_${Version}_x64-setup.exe"
$url = "https://github.com/MadsonWilliam/nexnotes/releases/download/v$Version/$file"
$sha = (Get-FileHash -Algorithm SHA256 (Resolve-Path $Installer)).Hash
$dir = Join-Path $PSScriptRoot "..\winget\manifests\m\MadsonWilliam\NexNotes\$Version"
New-Item -ItemType Directory -Force $dir | Out-Null

$utf8 = New-Object System.Text.UTF8Encoding($false)
function Write-Manifest([string]$name, [string]$text) {
  [IO.File]::WriteAllText((Join-Path $dir $name), $text.Replace("`r`n", "`n"), $utf8)
}

Write-Manifest "$id.yaml" @"
# yaml-language-server: `$schema=https://aka.ms/winget-manifest.version.$mv.schema.json
PackageIdentifier: $id
PackageVersion: $Version
DefaultLocale: pt-BR
ManifestType: version
ManifestVersion: $mv
"@

Write-Manifest "$id.locale.pt-BR.yaml" @"
# yaml-language-server: `$schema=https://aka.ms/winget-manifest.defaultLocale.$mv.schema.json
PackageIdentifier: $id
PackageVersion: $Version
PackageLocale: pt-BR
Publisher: Madson William
PublisherUrl: https://github.com/MadsonWilliam
PackageName: NexNotes
PackageUrl: https://github.com/MadsonWilliam/nexnotes
License: $License
ShortDescription: Bloco de notas flutuante para Windows, aberto por Alt + /, leve e sempre à mão.
Moniker: nexnotes
Tags:
- notas
- notes
- markdown
- tauri
ReleaseNotesUrl: https://github.com/MadsonWilliam/nexnotes/releases/tag/v$Version
ManifestType: defaultLocale
ManifestVersion: $mv
"@

Write-Manifest "$id.installer.yaml" @"
# yaml-language-server: `$schema=https://aka.ms/winget-manifest.installer.$mv.schema.json
PackageIdentifier: $id
PackageVersion: $Version
InstallerType: nullsoft
Scope: user
InstallModes:
- interactive
- silent
- silentWithProgress
UpgradeBehavior: install
Installers:
- Architecture: x64
  InstallerUrl: $url
  InstallerSha256: $sha
ManifestType: installer
ManifestVersion: $mv
"@

"Manifesto em $dir (SHA-256 $sha)"
winget validate --manifest $dir

<#
.SYNOPSIS
  Mede o orçamento de desempenho do NexNotes (BLUEPRINT, seção 6) no executável de produção.

.DESCRIPTION
  Sobe o app com um atalho de teste (para não brigar com outro programa no Alt + /),
  mede memória escondida, CPU parada, tempo do atalho até a janela visível e com foco,
  e memória aberta. Encerra só o processo que ele mesmo abriu.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/measure.ps1
#>
param(
  [string]$Exe = "$PSScriptRoot\..\src-tauri\target\release\nexnotes.exe",
  [int]$Rounds = 10,
  # Memory and CPU only: never shows the window (does not take the focus from the user).
  [switch]$MemoryOnly,
  # Economy mode (M3) in test mode: the screen is closed 3 s after starting hidden.
  # Measures memory after that and, without -MemoryOnly, the time to reopen it.
  [switch]$Economy,
  # Fill the test database with this many notes first (BLUEPRINT 6: open memory with 1 000 notes).
  [int]$Notes = 0,
  # Experiment only: extra WebView2 browser arguments via the runtime's env var.
  [string]$WebViewArgs = ''
)
$ErrorActionPreference = 'Stop'

Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class NN {
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr GetKeyboardLayout(uint t);
  [DllImport("user32.dll")] public static extern uint MapVirtualKeyExW(uint c, uint t, IntPtr hkl);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int ToUnicodeEx(uint vk, uint sc, byte[] st, StringBuilder b, int n, uint f, IntPtr hkl);
  // Same rule as src-tauri/src/hotkey.rs find_key: plain key first, then Shift; no numpad, no AltGr.
  public static byte KeyFor(char ch) {
    IntPtr hkl = GetKeyboardLayout(0);
    foreach (bool shift in new[] { false, true })
      for (uint vk = 1; vk <= 0xFE; vk++) {
        if ((vk >= 0x10 && vk <= 0x12) || (vk >= 0x5B && vk <= 0x5D) || (vk >= 0x60 && vk <= 0x6F) || (vk >= 0xA0 && vk <= 0xA5)) continue;
        uint sc = MapVirtualKeyExW(vk, 0, hkl); if (sc == 0) continue;
        var st = new byte[256]; if (shift) st[0x10] = 0x80;
        var sb = new StringBuilder(8);
        if (ToUnicodeEx(vk, sc, st, sb, 8, 4, hkl) == 1 && sb[0] == ch && !shift) return (byte)vk;
      }
    throw new Exception("tecla não encontrada");
  }
  public delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr p);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static IntPtr Find(uint pid, string title) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, p) => { uint wp; GetWindowThreadProcessId(h, out wp);
      if (wp == pid) { var sb = new StringBuilder(256); GetWindowText(h, sb, 256);
        if (sb.ToString() == title) { found = h; return false; } }
      return true; }, IntPtr.Zero);
    return found;
  }
}
"@

function Get-Tree([int]$rootId) {
  $all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId
  $ids = @($rootId); $frontier = @($rootId)
  while ($frontier.Count) {
    $kids = @($all | Where-Object { $frontier -contains $_.ParentProcessId } | ForEach-Object { [int]$_.ProcessId })
    $ids += $kids; $frontier = $kids
  }
  Get-Process -Id $ids -ErrorAction SilentlyContinue
}
function Get-MemMB([int]$rootId) {
  $p = Get-Tree $rootId
  [pscustomobject]@{
    Processos   = $p.Count
    PrivadaMB   = [math]::Round(($p | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB, 1)
    WorkingSetMB = [math]::Round(($p | Measure-Object WorkingSet64 -Sum).Sum / 1MB, 1)
  }
}
function Send-Hotkey {
  # Test shortcut: Ctrl + Shift + (key that types "/") on the current layout.
  $vk = [NN]::KeyFor([char]'/')
  [NN]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero)   # Ctrl
  [NN]::keybd_event(0x10, 0, 0, [UIntPtr]::Zero)   # Shift
  [NN]::keybd_event($vk, 0, 0, [UIntPtr]::Zero)
  [NN]::keybd_event($vk, 0, 2, [UIntPtr]::Zero)
  [NN]::keybd_event(0x10, 0, 2, [UIntPtr]::Zero)
  [NN]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero)
}

$Exe = (Resolve-Path $Exe).Path
if (Get-Process nexnotes -ErrorAction SilentlyContinue) { throw "NexNotes já está aberto. Feche-o pela bandeja antes de medir." }

# Own data folder: measuring must never open (or force-kill on top of) the owner's notes.
$dataDir = Join-Path $PSScriptRoot ("..\__e2e_tmp__\measure-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force $dataDir | Out-Null
if ($Notes -gt 0) {
  # The app creates the schema; then the test database gets the notes.
  $env:NEXNOTES_DATA_DIR = $dataDir; $env:NEXNOTES_HOTKEY = 'Ctrl+Shift+/'
  $seed = Start-Process $Exe -PassThru
  $w = [Diagnostics.Stopwatch]::StartNew()
  while ([NN]::Find($seed.Id, 'NexNotes') -eq [IntPtr]::Zero -and $w.ElapsedMilliseconds -lt 10000) { Start-Sleep -Milliseconds 50 }
  Start-Sleep -Seconds 2
  Start-Process $Exe -ArgumentList '--quit' -Wait
  if (-not $seed.WaitForExit(8000)) { Stop-Process -Id $seed.Id -Force }
  Remove-Item Env:NEXNOTES_HOTKEY, Env:NEXNOTES_DATA_DIR
  & python -I (Join-Path $PSScriptRoot 'seed-notes.py') (Join-Path $dataDir 'nexnotes.db') $Notes
  if ($LASTEXITCODE -ne 0) { throw "não foi possível criar as notas de teste" }
}
$env:NEXNOTES_DATA_DIR = $dataDir
$env:NEXNOTES_HOTKEY = 'Ctrl+Shift+/'
if ($Economy) { $env:NEXNOTES_ECONOMY_SECONDS = '3' }
if ($WebViewArgs) { $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $WebViewArgs }
$sw = [Diagnostics.Stopwatch]::StartNew()
$proc = Start-Process $Exe -PassThru
Remove-Item Env:NEXNOTES_HOTKEY, Env:NEXNOTES_DATA_DIR
if ($Economy) { Remove-Item Env:NEXNOTES_ECONOMY_SECONDS }
if ($WebViewArgs) { Remove-Item Env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS }
try {
  $hwnd = [IntPtr]::Zero
  while ($hwnd -eq [IntPtr]::Zero -and $sw.ElapsedMilliseconds -lt 10000) { Start-Sleep -Milliseconds 20; $hwnd = [NN]::Find($proc.Id, 'NexNotes') }
  if ($hwnd -eq [IntPtr]::Zero) { throw "Janela do NexNotes não encontrada." }
  $startMs = $sw.ElapsedMilliseconds

  Start-Sleep -Seconds 8
  $hidden = Get-MemMB $proc.Id
  $cim = Get-CimInstance Win32_Process
  $detail = Get-Tree $proc.Id | ForEach-Object {
    $cl = ($cim | Where-Object ProcessId -eq $_.Id).CommandLine
    $type = if ($cl -match '--type=([\w-]+)') { $Matches[1] } else { 'principal' }
    if ($cl -match '--utility-sub-type=([\w.]+)') { $type += " ($($Matches[1]))" }
    [pscustomobject]@{ Processo = $_.ProcessName; Tipo = $type; PrivadaMB = [math]::Round($_.PrivateMemorySize64 / 1MB, 1) }
  }

  $t0 = (Get-Tree $proc.Id | ForEach-Object { $_.TotalProcessorTime.TotalMilliseconds } | Measure-Object -Sum).Sum
  Start-Sleep -Seconds 10
  $t1 = (Get-Tree $proc.Id | ForEach-Object { $_.TotalProcessorTime.TotalMilliseconds } | Measure-Object -Sum).Sum
  $cpuPct = [math]::Round(($t1 - $t0) / (10000 * [Environment]::ProcessorCount) * 100, 3)

  $times = @(); $focusOk = 0
  if ($MemoryOnly -or $Economy) { $Rounds = 0; $open = [pscustomobject]@{ PrivadaMB = 'n/d'; WorkingSetMB = 'n/d' } }
  $reopenMs = 'n/d'
  if ($Economy -and -not $MemoryOnly) {
    # The window was destroyed: the hotkey builds a new one (new handle).
    $w = [Diagnostics.Stopwatch]::StartNew()
    Send-Hotkey
    $h2 = [IntPtr]::Zero
    while ($w.ElapsedMilliseconds -lt 5000) {
      $h2 = [NN]::Find($proc.Id, 'NexNotes')
      if ($h2 -ne [IntPtr]::Zero -and [NN]::IsWindowVisible($h2) -and [NN]::GetForegroundWindow() -eq $h2) { break }
      Start-Sleep -Milliseconds 5
    }
    $reopenMs = [math]::Round($w.Elapsed.TotalMilliseconds, 1)
    Start-Sleep -Milliseconds 800
    $open = Get-MemMB $proc.Id
    Send-Hotkey
  }
  for ($i = 0; $i -lt $Rounds; $i++) {
    $w = [Diagnostics.Stopwatch]::StartNew()
    Send-Hotkey
    while (-not [NN]::IsWindowVisible($hwnd) -and $w.ElapsedMilliseconds -lt 2000) { }
    while ([NN]::GetForegroundWindow() -ne $hwnd -and $w.ElapsedMilliseconds -lt 2000) { }
    $times += $w.Elapsed.TotalMilliseconds
    if ([NN]::GetForegroundWindow() -eq $hwnd) { $focusOk++ }
    Start-Sleep -Milliseconds 400
    if ($i -eq $Rounds - 1) { $open = Get-MemMB $proc.Id }
    Send-Hotkey
    $w2 = [Diagnostics.Stopwatch]::StartNew()
    while ([NN]::IsWindowVisible($hwnd) -and $w2.ElapsedMilliseconds -lt 2000) { }
    Start-Sleep -Milliseconds 300
  }
  $sorted = @($times | Sort-Object)
  if ($sorted.Count -eq 0) { $sorted = @([double]::NaN) }
  # Newest installer (older versions may still be in the folder).
  $installer = Get-ChildItem "$PSScriptRoot\..\src-tauri\target\release\bundle\nsis\*.exe" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1

  [pscustomobject]@{
    'Instalador (MB)'              = if ($installer) { "$([math]::Round($installer.Length / 1MB, 2)) ($($installer.Name))" } else { 'n/d' }
    'Início até a janela existir (ms)' = $startMs
    'Escondida: processos'         = $hidden.Processos
    'Escondida: memória privada (MB)' = $hidden.PrivadaMB
    'Escondida: working set (MB)'  = $hidden.WorkingSetMB
    'Aberta: memória privada (MB)' = $open.PrivadaMB
    'Aberta: working set (MB)'     = $open.WorkingSetMB
    'CPU parada, 10 s (%)'         = $cpuPct
    'Atalho até visível+foco, mediana (ms)' = [math]::Round($sorted[[int]($sorted.Count / 2)], 1)
    'Atalho até visível+foco, pior (ms)'    = [math]::Round($sorted[-1], 1)
    'Rodadas com foco'             = "$focusOk de $Rounds"
    'Modo econômico (teste)'       = if ($Economy) { 'ligado: tela fechada 3 s depois de esconder' } else { 'desligado' }
    'Reabrir depois do modo econômico (ms)' = $reopenMs
  } | Format-List
  'Processos com a janela escondida:'
  $detail | Sort-Object PrivadaMB -Descending | Format-Table -AutoSize
}
finally {
  Get-Tree $proc.Id | Sort-Object Id -Descending | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 500
  Remove-Item -Recurse -Force $dataDir -ErrorAction SilentlyContinue
}

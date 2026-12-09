<#
.SYNOPSIS
  Teste de ponta a ponta da E02 (nota nunca se perde) no executável de produção.

.DESCRIPTION
  Usa uma pasta de dados temporária (__e2e_tmp__) via NEXNOTES_DATA_DIR e um atalho
  de teste via NEXNOTES_HOTKEY: as notas do dono e o Raycast não são tocados.
  Lê o banco com o sqlite3 do Python depois que o app fecha.
  Cenários:
    (M1) No editor, Enter cria um parágrafo: no Markdown isso é uma linha em branco.
    1. Digitar, esperar o salvamento, MATAR o processo, conferir o banco.
    2. Abrir de novo: abre na última nota (texto novo é acrescentado à mesma nota).
    3. Digitar e sair com `--quit` 50 ms depois (antes do salvamento de 300 ms): nada se perde.
    4. Banco corrompido: o app abre, guarda o arquivo danificado e cria um novo.
    5. `--quit` sem app aberto. 6. (M2) Ctrl+N entre duas notas.
    7. (M3) Modo econômico (teste: 3 s): esconder, a tela fecha só depois de salvar,
       o atalho reabre na mesma nota, e "Sair" com a tela fechada não perde nada.
    8. (M4) Backup diário: ao iniciar, uma cópia íntegra em backups; abrir de novo
       no mesmo dia não cria outra.
  Encerra só os processos que ele mesmo abriu. Apaga só a própria pasta temporária.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/e2e-persist.ps1
#>
param([string]$Exe = "$PSScriptRoot\..\src-tauri\target\release\nexnotes.exe")
$ErrorActionPreference = 'Stop'
$Exe = (Resolve-Path $Exe).Path
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public static class E2E {
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr GetKeyboardLayout(uint t);
  [DllImport("user32.dll")] public static extern uint MapVirtualKeyExW(uint c, uint t, IntPtr hkl);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int ToUnicodeEx(uint vk, uint sc, byte[] st, StringBuilder b, int n, uint f, IntPtr hkl);
  public delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr p);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static IntPtr Find(uint pid) { IntPtr f = IntPtr.Zero;
    EnumWindows((h, p) => { uint wp; GetWindowThreadProcessId(h, out wp);
      if (wp == pid) { var sb = new StringBuilder(64); GetWindowText(h, sb, 64); if (sb.ToString() == "NexNotes") { f = h; return false; } }
      return true; }, IntPtr.Zero); return f; }
  // Key that types `ch` with no modifier (same rule as hotkey.rs).
  public static byte KeyFor(char ch) { IntPtr hkl = GetKeyboardLayout(0);
    for (uint vk = 1; vk <= 0xFE; vk++) {
      if ((vk >= 0x10 && vk <= 0x12) || (vk >= 0x5B && vk <= 0x5D) || (vk >= 0x60 && vk <= 0x6F) || (vk >= 0xA0 && vk <= 0xA5)) continue;
      uint sc = MapVirtualKeyExW(vk, 0, hkl); if (sc == 0) continue;
      var sb = new StringBuilder(8);
      if (ToUnicodeEx(vk, sc, new byte[256], sb, 8, 4, hkl) == 1 && sb[0] == ch) return (byte)vk; }
    throw new Exception("tecla não encontrada"); }
}
"@

# Single instance: an already-open NexNotes (e.g. the installed one) would swallow our launches.
if (Get-Process nexnotes -ErrorAction SilentlyContinue) { throw "O NexNotes já está aberto. Feche-o pela bandeja (Sair) antes do teste." }

$root = Join-Path $PSScriptRoot "..\__e2e_tmp__"
$data = Join-Path $root ("persist-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
$dataRoot = $data   # cleanup removes all of it
New-Item -ItemType Directory -Force $data | Out-Null
$db = Join-Path $data 'nexnotes.db'
$results = @()
$started = @()

function Start-App([switch]$Economy) {
  $env:NEXNOTES_DATA_DIR = $data; $env:NEXNOTES_HOTKEY = 'Ctrl+Shift+/'
  if ($Economy) { $env:NEXNOTES_ECONOMY_SECONDS = '3' }
  $p = Start-Process $Exe -PassThru
  Remove-Item Env:NEXNOTES_DATA_DIR, Env:NEXNOTES_HOTKEY
  if ($Economy) { Remove-Item Env:NEXNOTES_ECONOMY_SECONDS }
  $script:started += $p.Id
  $sw = [Diagnostics.Stopwatch]::StartNew()
  do { Start-Sleep -Milliseconds 100; $h = [E2E]::Find($p.Id) } while ($h -eq [IntPtr]::Zero -and $sw.ElapsedMilliseconds -lt 10000)
  if ($h -eq [IntPtr]::Zero) { throw "janela não apareceu" }
  Start-Sleep -Milliseconds 1500   # screen loaded and bootstrapped
  [pscustomobject]@{ Proc = $p; Hwnd = $h }
}
function Show-App($app) {
  if ($app.Hwnd -ne [IntPtr]::Zero -and [E2E]::GetForegroundWindow() -eq $app.Hwnd) { return }
  $vk = [E2E]::KeyFor([char]'/')
  foreach ($k in 0x11, 0x10, $vk) { [E2E]::keybd_event($k, 0, 0, [UIntPtr]::Zero) }
  foreach ($k in $vk, 0x10, 0x11) { [E2E]::keybd_event($k, 0, 2, [UIntPtr]::Zero) }
  $sw = [Diagnostics.Stopwatch]::StartNew()
  # Economy mode may have closed the window: the shortcut builds a new one (new handle).
  while ($sw.ElapsedMilliseconds -lt 5000) {
    $h = [E2E]::Find($app.Proc.Id)
    if ($h -ne [IntPtr]::Zero -and [E2E]::GetForegroundWindow() -eq $h) { $app.Hwnd = $h; break }
    Start-Sleep -Milliseconds 20
  }
  if ([E2E]::GetForegroundWindow() -ne $app.Hwnd) { throw "janela não recebeu o foco" }
  Start-Sleep -Milliseconds 200
}
function Tree-Count([int]$rootId) {
  $all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId
  $ids = @($rootId); $frontier = @($rootId)
  while ($frontier.Count) {
    $kids = @($all | Where-Object { $frontier -contains $_.ParentProcessId } | ForEach-Object { [int]$_.ProcessId })
    $ids += $kids; $frontier = $kids
  }
  $ids.Count
}
# Types one key at a time and only while NexNotes has the focus: if the user (or
# anything else) takes the focus, stop at once so no key lands in another program.
class FocusLost : System.Exception { FocusLost([string]$m) : base($m) {} }
function Type-Text($app, [string]$keys) {
  $tokens = [regex]::Matches($keys, '\^\{[A-Z]+\}|\^.|\{[A-Z]+\}|.') | ForEach-Object { $_.Value }
  foreach ($t in $tokens) {
    if ([E2E]::GetForegroundWindow() -ne $app.Hwnd) { throw [FocusLost]::new("foco saiu do NexNotes durante a digitação") }
    [System.Windows.Forms.SendKeys]::SendWait($t)
    Start-Sleep -Milliseconds 15
  }
  if ([E2E]::GetForegroundWindow() -ne $app.Hwnd) { throw [FocusLost]::new("foco saiu do NexNotes durante a digitação") }
}
# Esc hides the window on purpose: check the focus BEFORE the key only.
function Send-Esc($app) {
  if ([E2E]::GetForegroundWindow() -ne $app.Hwnd) { throw [FocusLost]::new("foco saiu do NexNotes antes do Esc") }
  [System.Windows.Forms.SendKeys]::SendWait('{ESC}')
}
function Wait-Exit($app, [int]$ms) { if (-not $app.Proc.WaitForExit($ms)) { throw "o app não fechou em $ms ms" } }
function Query([string]$sql) {
  # ensure_ascii: \u escapes survive any console code page; ConvertFrom-Json decodes them.
  $py = "import sqlite3,sys,json; c=sqlite3.connect(sys.argv[1]); print(json.dumps(c.execute(sys.argv[2]).fetchall(), ensure_ascii=True))"
  $out = & python -I -c $py $db $sql
  if ($LASTEXITCODE -ne 0) { throw "falha ao ler o banco" }
  ,($out | ConvertFrom-Json)
}
function Check([string]$name, [bool]$ok, [string]$detail) {
  $script:results += [pscustomobject]@{ Cenario = $name; Resultado = $(if ($ok) { 'OK' } else { 'FALHOU' }); Detalhe = $detail }
}
# Shows invisible differences (CR, stray keys) when a check fails.
function Codes([string]$s) { ($s.ToCharArray() | ForEach-Object { '{0:x}' -f [int]$_ }) -join ' ' }

try {
  # 1. type, wait for autosave, kill
  $app = Start-App; Show-App $app
  Type-Text $app "Teste e2e kill{ENTER}acentuação ok"
  Start-Sleep -Milliseconds 1200
  Stop-Process -Id $app.Proc.Id -Force; $app.Proc.WaitForExit(5000) | Out-Null
  $rows = Query "SELECT body FROM notes"
  $body1 = if ($rows.Count -eq 1) { $rows[0][0] } else { '' }
  Check '1. Matar o processo depois de digitar' ($rows.Count -eq 1 -and $body1 -eq "Teste e2e kill`n`nacentuação ok") "notas=$($rows.Count) codigos=$(Codes $body1)"

  # 2. reopen: same note is loaded (new text joins it, no second note)
  $app = Start-App; Show-App $app
  Type-Text $app "^{END}{ENTER}reaberta"
  Start-Sleep -Milliseconds 1200
  Stop-Process -Id $app.Proc.Id -Force; $app.Proc.WaitForExit(5000) | Out-Null
  $rows = Query "SELECT body FROM notes"
  $body2 = if ($rows.Count -ge 1) { $rows[0][0] } else { '' }
  Check '2. Abre na última nota' ($rows.Count -eq 1 -and $body2 -eq "Teste e2e kill`n`nacentuação ok`n`nreaberta") "notas=$($rows.Count) texto='$body2'"

  # 3. type and quit 50 ms later (inside the 300 ms debounce): the quit gate must save it
  $app = Start-App; Show-App $app
  Type-Text $app "^{END}{ENTER}sair rapido"
  Start-Sleep -Milliseconds 50
  $sw = [Diagnostics.Stopwatch]::StartNew()
  Start-Process $Exe -ArgumentList '--quit' -Wait
  Wait-Exit $app 5000
  $quitMs = $sw.ElapsedMilliseconds
  $rows = Query "SELECT body FROM notes"
  $body3 = if ($rows.Count -ge 1) { $rows[0][0] } else { '' }
  Check '3. Sair 50 ms depois de digitar (--quit)' ($body3.EndsWith("sair rapido")) "fechou em $quitMs ms; final='$($body3.Substring([Math]::Max(0, $body3.Length - 30)))'"

  # 4. corrupt database: app opens, original kept, new db works
  $garbage = [byte[]](1..8192 | ForEach-Object { 0xA5 })
  Remove-Item "$db-wal", "$db-shm" -ErrorAction SilentlyContinue
  [IO.File]::WriteAllBytes($db, $garbage)
  $app = Start-App
  $moved = Get-ChildItem $data -Filter 'nexnotes.corrompido-*.db' | Select-Object -First 1
  $kept = $moved -and ([IO.File]::ReadAllBytes($moved.FullName).Length -eq 8192)
  Show-App $app
  Type-Text $app "nota depois da recuperacao"
  Start-Sleep -Milliseconds 1200
  Start-Process $Exe -ArgumentList '--quit' -Wait; Wait-Exit $app 5000
  $rows = Query "SELECT body FROM notes"
  Check '4. Banco corrompido' ($kept -and $rows.Count -eq 1 -and $rows[0][0] -eq 'nota depois da recuperacao') "copia guardada=$kept; notas no banco novo=$($rows.Count)"

  # 5. `--quit` with no NexNotes running: exits at once, opens nothing
  $data5 = Join-Path $data 'quit-vazio'
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $env:NEXNOTES_DATA_DIR = $data5
  $q = Start-Process $Exe -ArgumentList '--quit' -PassThru
  Remove-Item Env:NEXNOTES_DATA_DIR
  $script:started += $q.Id
  $exited = $q.WaitForExit(5000)
  $made = Test-Path (Join-Path $data5 'nexnotes.db')   # must not even open a database
  Check '5. --quit sem app aberto' ($exited -and -not $made) "saiu=$exited em $($sw.ElapsedMilliseconds) ms; abriu banco=$made"
  # 6. (M2) Write a note, Ctrl+N, write another, kill: both notes must be stored
  $data = Join-Path $data 'duas-notas'
  $db = Join-Path $data 'nexnotes.db'
  New-Item -ItemType Directory -Force $data | Out-Null
  $app = Start-App; Show-App $app
  Type-Text $app "Nota um"
  Start-Sleep -Milliseconds 400
  Type-Text $app "^n"
  Start-Sleep -Milliseconds 800
  Type-Text $app "Nota dois"
  Start-Sleep -Milliseconds 1200
  Stop-Process -Id $app.Proc.Id -Force; $app.Proc.WaitForExit(5000) | Out-Null
  $rows = Query "SELECT body FROM notes ORDER BY created_at"
  $bodies = @($rows | ForEach-Object { $_[0] })
  Check '6. Ctrl+N entre duas notas' ($bodies.Count -eq 2 -and $bodies[0] -eq 'Nota um' -and $bodies[1] -eq 'Nota dois') "notas=$($bodies.Count): $($bodies -join ' | ')"

  # 7. (M3) Economy mode: hide right after typing, wait for the screen to close, reopen, quit closed
  $data = Join-Path $data 'economico'
  $db = Join-Path $data 'nexnotes.db'
  New-Item -ItemType Directory -Force $data | Out-Null
  $app = Start-App -Economy; Show-App $app
  Type-Text $app "Antes de liberar"
  Send-Esc $app                               # hides at once, saving on the way
  Start-Sleep -Seconds 6
  $closed = ([E2E]::Find($app.Proc.Id) -eq [IntPtr]::Zero)
  $procs = Tree-Count $app.Proc.Id
  $app.Hwnd = [IntPtr]::Zero
  Show-App $app                               # builds the screen again
  Start-Sleep -Milliseconds 1500
  Type-Text $app "^{END} e depois"
  Start-Sleep -Milliseconds 1200
  Send-Esc $app
  Start-Sleep -Seconds 6
  $closed2 = ([E2E]::Find($app.Proc.Id) -eq [IntPtr]::Zero)
  $sw = [Diagnostics.Stopwatch]::StartNew()
  Start-Process $Exe -ArgumentList '--quit' -Wait; Wait-Exit $app 5000
  $quitMs = $sw.ElapsedMilliseconds
  $rows = Query "SELECT body FROM notes"
  $b7 = if ($rows.Count -ge 1) { $rows[0][0] } else { '' }
  Check '7. Modo econômico' ($closed -and $closed2 -and $procs -eq 1 -and $rows.Count -eq 1 -and $b7 -eq 'Antes de liberar e depois') "tela fechada=$closed/$closed2; processos=$procs; sair=$quitMs ms; notas=$($rows.Count): '$b7'"

  # 8. (M4) Daily backup at start: one checked copy, not two on the same day
  $data = Join-Path $data 'backup'
  $db = Join-Path $data 'nexnotes.db'
  New-Item -ItemType Directory -Force $data | Out-Null
  $app = Start-App; Show-App $app
  Type-Text $app "Nota do backup"
  Start-Sleep -Milliseconds 1200
  Start-Process $Exe -ArgumentList '--quit' -Wait; Wait-Exit $app 5000
  $app = Start-App                            # second start on the same day: no new copy
  Start-Sleep -Seconds 2
  Start-Process $Exe -ArgumentList '--quit' -Wait; Wait-Exit $app 5000
  $bdir = Join-Path $data 'backups'
  $copies = @(Get-ChildItem $bdir -Filter 'nexnotes-*.db' -ErrorAction SilentlyContinue)
  $ok8 = $false; $info = ''
  if ($copies.Count -eq 1) {
    $py = "import sqlite3,sys; c=sqlite3.connect('file:'+sys.argv[1]+'?mode=ro',uri=True); print(c.execute('PRAGMA integrity_check').fetchone()[0], c.execute('SELECT count(*) FROM notes').fetchone()[0])"
    $info = (& python -I -c $py $copies[0].FullName) -join ' '
    $ok8 = $info -match '^ok \d+$'
  }
  Check '8. Backup diário' ($copies.Count -eq 1 -and $ok8) "copias=$($copies.Count); conferencia='$info'"
}
catch [FocusLost] {
  # Not an app result either way: the keys stopped before reaching anything else.
  $script:results += [pscustomobject]@{ Cenario = "cenário $($results.Count + 1)"; Resultado = 'INCONCLUSIVO'; Detalhe = "$($_.Exception.Message). Rode de novo sem mexer no PC." }
}
finally {
  foreach ($id in $started) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 300
  Remove-Item -Recurse -Force $dataRoot -ErrorAction SilentlyContinue
}
$results | Format-Table -AutoSize -Wrap
if ($results.Resultado -contains 'FALHOU') { exit 1 }
if ($results.Resultado -contains 'INCONCLUSIVO') { exit 2 }

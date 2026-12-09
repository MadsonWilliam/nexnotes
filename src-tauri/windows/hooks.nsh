; NexNotes installer hooks (Tauri: bundle.windows.nsis.installerHooks).
; Uninstall removes the "Iniciar com o Windows" entry the app wrote (M3).
; If an update runs this, the app writes the entry again on its next start
; (it checks the preference at every start), so nothing is lost.
!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "NexNotes"
!macroend

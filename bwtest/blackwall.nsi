; Blackwall installer. Same switches as the 1.8.0 one:
;   /S no window   /UPDATE started by Blackwall's own updater   /OPEN open it afterwards   /HIDDEN ...in the background
; New: the files are unpacked next to the old version and swapped in at the end, so an update that's cut off, or a file another
; app is holding, leaves the old version working.
Unicode true
!include MUI2.nsh
!include FileFunc.nsh
!include LogicLib.nsh
!ifndef VER
  !error "VER"
!endif
Name "Blackwall"
BrandingText "Redcrow"
OutFile "${OUT}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\Blackwall"
SetCompressor /SOLID lzma
SetCompressorDictSize 64
ShowInstDetails nevershow
ShowUninstDetails nevershow
!define EXE "Blackwall.exe"
!define UN "Software\Microsoft\Windows\CurrentVersion\Uninstall"
!define MUI_ICON "${SRC}/blackwall.ico"
!define MUI_UNICON "${SRC}/blackwall.ico"
!insertmacro MUI_PAGE_INSTFILES
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipFinish
!define MUI_FINISHPAGE_TITLE "Blackwall is installed"
!define MUI_FINISHPAGE_TEXT "Blackwall is ready. It keeps itself up to date from now on."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Open Blackwall"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
VIProductVersion "${VER}.0"
VIAddVersionKey ProductName "Blackwall"
VIAddVersionKey FileDescription "Blackwall Setup"
VIAddVersionKey FileVersion "${VER}"
VIAddVersionKey LegalCopyright "Redcrow"

Var Update
Var Open
Var Hidden
Var Free      ; 1 when Blackwall isn't running
Var Tries

Function SkipFinish
  ${If} $Update == 1
    Abort
  ${EndIf}
FunctionEnd

Function OpenApp
  SetOutPath "$INSTDIR"
  ${If} $Hidden == 1
    Exec '"$INSTDIR\${EXE}" --hidden'
  ${Else}
    Exec '"$INSTDIR\${EXE}"'
  ${EndIf}
FunctionEnd

Function .onInit
  StrCpy $Update 0
  StrCpy $Open 0
  StrCpy $Hidden 0
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/UPDATE" $R1
  ${IfNot} ${Errors}
    StrCpy $Update 1
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "/OPEN" $R1
  ${IfNot} ${Errors}
    StrCpy $Open 1
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "/HIDDEN" $R1
  ${IfNot} ${Errors}
    StrCpy $Hidden 1
  ${EndIf}
  System::Call 'kernel32::CreateMutex(p 0, i 0, t "RedcrowSetup-Blackwall") p .r1 ?e'
  Pop $R0
  ${If} $R0 == 183
    ${If} $Update == 0
      MessageBox MB_OK|MB_ICONINFORMATION "Blackwall is already being installed." /SD IDOK
      SetErrorLevel 4
      Quit
    ${EndIf}
    ${If} $Open == 0
      SetErrorLevel 4
      Quit
    ${EndIf}
    ; Blackwall was reopened while its update was going in: wait for that to finish, then just open it
    System::Call 'kernel32::WaitForSingleObject(p r1, i 180000) i .r2'
    ${If} ${FileExists} "$INSTDIR\${EXE}"
      Call OpenApp
    ${EndIf}
    SetErrorLevel 4
    Quit
  ${EndIf}
  ${If} $Update == 1
    SetAutoClose true
  ${EndIf}
FunctionEnd

; waits until Blackwall.exe isn't in use, up to $R8 half seconds
Function WaitFree
  StrCpy $Free 0
  ${Do}
    ${IfNot} ${FileExists} "$INSTDIR\${EXE}"
      StrCpy $Free 1
      ${ExitDo}
    ${EndIf}
    ClearErrors
    FileOpen $R7 "$INSTDIR\${EXE}" a
    ${IfNot} ${Errors}
      FileClose $R7
      StrCpy $Free 1
      ${ExitDo}
    ${EndIf}
    IntOp $R8 $R8 - 1
    ${If} $R8 < 1
      ${ExitDo}
    ${EndIf}
    Sleep 500
  ${Loop}
FunctionEnd

Function CloseApp
  nsExec::Exec 'taskkill /IM "${EXE}" /F'
  Pop $0
  Sleep 800
FunctionEnd

; gives up without touching the version that's there
Function GiveUp
  SetOutPath "$TEMP"
  RMDir /r "$INSTDIR.new"
  ${If} $Open == 1
  ${AndIf} ${FileExists} "$INSTDIR\${EXE}"
    Call OpenApp
  ${EndIf}
  SetErrorLevel 3
  Quit
FunctionEnd

; older copies that registered themselves under another name for this same folder
Function OldEntries
  StrCpy $0 0
  ${Do}
    EnumRegKey $1 HKCU "${UN}" $0
    ${If} $1 == ""
      ${ExitDo}
    ${EndIf}
    ${If} $1 != "Blackwall"
      ReadRegStr $2 HKCU "${UN}\$1" UninstallString
      StrLen $3 '"$INSTDIR\'
      StrCpy $4 $2 $3
      StrLen $5 "$INSTDIR\"
      StrCpy $6 $2 $5
      ${If} $4 == '"$INSTDIR\'
      ${OrIf} $6 == "$INSTDIR\"
        DeleteRegKey HKCU "${UN}\$1"
        ${Continue}
      ${EndIf}
    ${EndIf}
    IntOp $0 $0 + 1
  ${Loop}
FunctionEnd

Section "Install"
  ; an update that was cut off at the swap: put the old version back first
  ${IfNot} ${FileExists} "$INSTDIR\${EXE}"
  ${AndIf} ${FileExists} "$INSTDIR.old\${EXE}"
    RMDir /r "$INSTDIR"
    Rename "$INSTDIR.old" "$INSTDIR"
  ${EndIf}

  ${If} $Update == 1
    StrCpy $R8 40
    Call WaitFree
    ${If} $Free == 0
    ${AndIf} $Open == 0
      SetErrorLevel 3
      Quit
    ${EndIf}
  ${EndIf}

  RMDir /r "$INSTDIR.new"
  RMDir /r "$INSTDIR.old"
  ClearErrors
  SetOutPath "$INSTDIR.new"
  File /r "${SRC}/*"
  WriteUninstaller "$INSTDIR.new\Uninstall Blackwall.exe"
  SetOutPath "$TEMP"
  ${If} ${Errors}
  ${OrIfNot} ${FileExists} "$INSTDIR.new\${EXE}"
    Call GiveUp
  ${EndIf}

  ; Blackwall was opened again meanwhile: a quiet update leaves it alone and goes in next time
  ${If} $Update == 1
  ${AndIf} $Open == 0
    StrCpy $R8 2
    Call WaitFree
    ${If} $Free == 0
      Call GiveUp
    ${EndIf}
  ${EndIf}

  ${Do}
    Call CloseApp
    StrCpy $R8 20
    Call WaitFree
    ${If} $Free == 1
      ${ExitDo}
    ${EndIf}
    ${If} $Update == 1
      Call GiveUp
    ${EndIf}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Blackwall is still open. Close it, then click Retry." /SD IDCANCEL IDRETRY again
    Call GiveUp
    again:
  ${Loop}

  ; the swap. Antivirus can hold files for a few seconds, so both steps keep trying for a while
  ${If} ${FileExists} "$INSTDIR\*.*"
    StrCpy $Tries 0
    ${Do}
      ClearErrors
      Rename "$INSTDIR" "$INSTDIR.old"
      ${IfNot} ${Errors}
        ${ExitDo}
      ${EndIf}
      IntOp $Tries $Tries + 1
      ${If} $Tries > 30
        MessageBox MB_OK|MB_ICONEXCLAMATION "Another program is using Blackwall's folder, so nothing was changed. Close File Explorer windows showing it and run this again." /SD IDOK
        Call GiveUp
      ${EndIf}
      Sleep 500
    ${Loop}
  ${EndIf}
  StrCpy $Tries 0
  ${Do}
    ClearErrors
    Rename "$INSTDIR.new" "$INSTDIR"
    ${IfNot} ${Errors}
      ${ExitDo}
    ${EndIf}
    IntOp $Tries $Tries + 1
    ${If} $Tries > 40
      Rename "$INSTDIR.old" "$INSTDIR"
      Call GiveUp
    ${EndIf}
    Sleep 500
  ${Loop}
  RMDir /r "$INSTDIR.old"   ; anything another app still holds goes next time

  SetOutPath "$INSTDIR"
  Delete "$SMPROGRAMS\Blackwall.lnk"
  CreateShortcut "$SMPROGRAMS\Blackwall.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\blackwall-f.ico"
  ${If} ${FileExists} "$DESKTOP\Blackwall.lnk"
    Delete "$DESKTOP\Blackwall.lnk"
    CreateShortcut "$DESKTOP\Blackwall.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\blackwall-f.ico"
  ${EndIf}
  Call OldEntries
  WriteRegStr HKCU "${UN}\Blackwall" DisplayName "Blackwall"
  WriteRegStr HKCU "${UN}\Blackwall" DisplayVersion "${VER}"
  WriteRegStr HKCU "${UN}\Blackwall" Publisher "Redcrow"
  WriteRegStr HKCU "${UN}\Blackwall" DisplayIcon "$INSTDIR\blackwall-f.ico"
  WriteRegStr HKCU "${UN}\Blackwall" InstallLocation "$INSTDIR"
  WriteRegStr HKCU "${UN}\Blackwall" UninstallString '"$INSTDIR\Uninstall Blackwall.exe"'
  WriteRegDWORD HKCU "${UN}\Blackwall" NoModify 1
  WriteRegDWORD HKCU "${UN}\Blackwall" NoRepair 1
SectionEnd

Function .onInstSuccess
  ${If} $Open == 1
    Call OpenApp
  ${EndIf}
FunctionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM "${EXE}" /F'
  Pop $0
  Sleep 1000
  Delete "$SMPROGRAMS\Blackwall.lnk"
  Delete "$DESKTOP\Blackwall.lnk"
  RMDir /r "$INSTDIR.old"
  RMDir /r "$INSTDIR.new"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UN}\Blackwall"
SectionEnd

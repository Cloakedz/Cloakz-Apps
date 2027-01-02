; The launcher's installer. One step: it installs for this Windows account (no admin) and opens the launcher.
; The launcher updates itself by running a newer one of these: /S no window, /UPDATE this is an update, /OPEN open it afterwards, /D=folder.
Unicode true
RequestExecutionLevel user
ManifestDPIAware true
SetCompressor /SOLID ${PACK}
CRCCheck force
AllowSkipFiles off
AutoCloseWindow true
ShowInstDetails nevershow
ShowUninstDetails nevershow
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
!include "${PAYLOAD}"
!define NAME "Cloakz Launcher"
!define EXE "$INSTDIR\${NAME}.exe"
!define LOCATION "$LOCALAPPDATA\Programs\${NAME}"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Cloakz.Launcher"
Name "${NAME}"
OutFile "${SETUP}"
InstallDir "${LOCATION}"
BrandingText "Cloakz"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1033 "ProductName" "${NAME}"
VIAddVersionKey /LANG=1033 "FileDescription" "${NAME} setup"
VIAddVersionKey /LANG=1033 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1033 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1033 "CompanyName" "Cloakz"
VIAddVersionKey /LANG=1033 "LegalCopyright" "Cloakz"
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Var Update
Var Open

; waits up to a minute for the launcher to close: until then Windows won't let its program be written to
!macro WaitForClose
  StrCpy $1 0
  ${DoWhile} ${FileExists} "${EXE}"
    ClearErrors
    FileOpen $0 "${EXE}" a
    ${IfNot} ${Errors}
      FileClose $0
      ${ExitDo}
    ${EndIf}
    IntOp $1 $1 + 1
    ${If} $1 > 120
      MessageBox MB_OK|MB_ICONSTOP "Close the ${NAME}, then try again." /SD IDOK
      SetErrorLevel 2
      Quit
    ${EndIf}
    Sleep 500
  ${Loop}
!macroend

Function .onInit
  SetShellVarContext current
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/UPDATE" $0
  ${IfNot} ${Errors}
    StrCpy $Update 1
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "/OPEN" $0
  ${IfNot} ${Errors}
    StrCpy $Open 1
  ${EndIf}
  ${IfNot} $Update == 1
  ${AndIfNot} ${Silent}
    StrCpy $Open 1
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\*.*"
  ${AndIfNot} ${FileExists} "${EXE}"
    ${DirState} "$INSTDIR" $0
    ${If} $0 = 1
      MessageBox MB_OK|MB_ICONSTOP "There are other files in $INSTDIR. Move them somewhere else, then try again." /SD IDOK
      SetErrorLevel 2
      Abort
    ${EndIf}
  ${EndIf}
FunctionEnd

Section "${NAME}"
  !insertmacro WaitForClose
  !insertmacro AddFiles
  ; a copy in any other folder (for testing) leaves Windows' app list and shortcuts alone
  ${If} $INSTDIR == "${LOCATION}"
    SetOutPath "$INSTDIR"
    WriteUninstaller "$INSTDIR\Uninstall.exe"
    CreateShortcut "$SMPROGRAMS\${NAME}.lnk" "${EXE}"
    ${IfNot} $Update == 1
      CreateShortcut "$DESKTOP\${NAME}.lnk" "${EXE}"
    ${EndIf}
    WriteRegStr HKCU "${KEY}" "DisplayName" "${NAME}"
    WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${KEY}" "DisplayIcon" "${EXE},0"
    WriteRegStr HKCU "${KEY}" "Publisher" "Cloakz"
    WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegDWORD HKCU "${KEY}" "NoModify" 1
    WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
    WriteRegDWORD HKCU "${KEY}" "EstimatedSize" ${SIZE_KB}
  ${EndIf}
SectionEnd

Function .onInstSuccess
  ${If} $Open == 1
    SetOutPath "$INSTDIR"
    Exec '"${EXE}"'
  ${EndIf}
FunctionEnd

Section "Uninstall"
  SetShellVarContext current
  ${IfNot} $INSTDIR == "${LOCATION}"
    Abort
  ${EndIf}
  !insertmacro WaitForClose
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Delete the games the launcher installed too?" /SD IDNO IDNO keep
    RMDir /r "$LOCALAPPDATA\Cloakz\Launcher"
  keep:
  Delete "$DESKTOP\${NAME}.lnk"
  Delete "$SMPROGRAMS\${NAME}.lnk"
  !insertmacro RemoveFiles
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR\resources"
  RMDir "$INSTDIR\locales"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${KEY}"
SectionEnd

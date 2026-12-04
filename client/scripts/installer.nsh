!ifndef BUILD_UNINSTALLER
  !macro customInit
    ; If a previous registry InstallLocation points to a non-existent folder
    ; (for example after a Windows user profile rename), fall back cleanly.
    ${ifNot} ${FileExists} "$INSTDIR\*.*"
      StrCpy $INSTDIR "$LOCALAPPDATA\Programs\${APP_FILENAME}"
    ${endif}
  !macroend

  !macro customInstall
    ; Delete previous Start Menu and Desktop shortcuts on both installs and updates
    ; so broken targets or cached old icons are always replaced cleanly.
    !ifndef DO_NOT_CREATE_START_MENU_SHORTCUT
      ${if} $oldStartMenuLink != ""
      ${andIf} ${FileExists} "$oldStartMenuLink"
        Delete "$oldStartMenuLink"
      ${endif}
      ${if} ${FileExists} "$newStartMenuLink"
        Delete "$newStartMenuLink"
      ${endif}
      !insertmacro createMenuDirectory
      CreateShortCut "$newStartMenuLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      ClearErrors
      WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
    !endif

    !ifndef DO_NOT_CREATE_DESKTOP_SHORTCUT
      ${ifNot} ${isNoDesktopShortcut}
        ${if} $oldDesktopLink != ""
        ${andIf} ${FileExists} "$oldDesktopLink"
          Delete "$oldDesktopLink"
        ${endif}
        ${if} ${FileExists} "$newDesktopLink"
          Delete "$newDesktopLink"
        ${endif}
        CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
        ClearErrors
        WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
      ${endif}
    !endif

    ; Notify Windows Shell to refresh desktop and icon cache immediately
    System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
  !macroend
!endif

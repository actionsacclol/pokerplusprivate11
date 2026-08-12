; Krypt Poker NSIS finish page — opt-in desktop shortcut (kryptguidelines §7.3).
;
; Two gotchas encoded here:
;   - ${APP_FILENAME}.exe, not ${APP_EXECUTABLE_FILENAME}.
;   - the top-level Function is wrapped in !ifndef BUILD_UNINSTALLER, or it also
;     lands in the uninstaller pass and trips NSIS warning 6010, which
;     electron-builder treats as fatal.

!ifndef BUILD_UNINSTALLER
Function CreateKryptDesktopShortcut
  CreateShortCut "$DESKTOP\${PRODUCT_NAME}.lnk" "$INSTDIR\${APP_FILENAME}.exe"
FunctionEnd
!endif

!macro customFinishPage
  !define MUI_FINISHPAGE_SHOWREADME ""
  !define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "Create desktop shortcut"
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION CreateKryptDesktopShortcut
  !define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_FILENAME}.exe"
  !define MUI_FINISHPAGE_RUN_TEXT "Launch ${PRODUCT_NAME}"
  !insertmacro MUI_PAGE_FINISH
!macroend

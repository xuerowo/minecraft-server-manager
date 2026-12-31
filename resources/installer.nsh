!macro customHeader
  !ifndef BUILD_UNINSTALLER
    InstallDir "$TEMP\${APP_FILENAME}"
  !endif
!macroend

!macro customInit
  SetOutPath $TEMP
  RMDir "$TEMP\${APP_FILENAME}"
!macroend

!macro findWorldstead _RETURN
  StrCpy ${_RETURN} 1
  ${if} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ClearErrors
    FileOpen ${_RETURN} "$INSTDIR\${APP_EXECUTABLE_FILENAME}" a
    ${if} ${Errors}
      StrCpy ${_RETURN} 0
    ${else}
      FileClose ${_RETURN}
      StrCpy ${_RETURN} 1
    ${endIf}
  ${endIf}
!macroend

!macro customCheckAppRunning
  StrCpy $R1 0
  checkWorldstead:
  !insertmacro findWorldstead $R0
  ${if} $R0 == 0
    IntOp $R1 $R1 + 1
    ${if} ${Silent}
    ${orIf} ${isUpdated}
      ${if} $R1 > 180
        SetErrorLevel 2
        Quit
      ${endIf}
      Sleep 1000
      Goto checkWorldstead
    ${endIf}
    ${if} $LANGUAGE == 1028
      StrCpy $R2 "據點還在執行。請在右下角的圖示上按右鍵，選「全部存檔並結束」，等伺服器存檔完成後再按「重試」。"
    ${elseif} $LANGUAGE == 2052
      StrCpy $R2 "据点还在运行。请在右下角的图标上点右键，选“全部存档并结束”，等服务器保存完成后再点“重试”。"
    ${else}
      StrCpy $R2 "Worldstead is still running. Right-click its icon in the notification area, choose 'Save all and quit', wait for your servers to finish saving, then click Retry."
    ${endIf}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$R2" IDRETRY checkWorldstead
    Quit
  ${endIf}
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "io.github.xuerowo.worldstead"
  ${endIf}
!macroend

!macro customRemoveFiles
  SetOutPath $TEMP
  ClearErrors
  Delete "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${if} ${Errors}
    SetErrorLevel 2
    Abort "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${endIf}
  Delete "$INSTDIR\${UNINSTALL_FILENAME}"
  Delete "$INSTDIR\uninstallerIcon.ico"
  Delete "$INSTDIR\*.dll"
  Delete "$INSTDIR\*.pak"
  Delete "$INSTDIR\icudtl.dat"
  Delete "$INSTDIR\snapshot_blob.bin"
  Delete "$INSTDIR\v8_context_snapshot.bin"
  Delete "$INSTDIR\vk_swiftshader_icd.json"
  Delete "$INSTDIR\LICENSE.electron.txt"
  Delete "$INSTDIR\LICENSES.chromium.html"
  Delete "$INSTDIR\locales\*.pak"
  RMDir "$INSTDIR\locales"
  RMDir /r "$INSTDIR\resources\app.asar.unpacked"
  Delete "$INSTDIR\resources\app.asar"
  Delete "$INSTDIR\resources\app-update.yml"
  Delete "$INSTDIR\resources\elevate.exe"
  Delete "$INSTDIR\resources\resources\icon.ico"
  RMDir "$INSTDIR\resources\resources"
  RMDir "$INSTDIR\resources"
  RMDir "$INSTDIR"
!macroend

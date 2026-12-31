!macro findWorldstead _RETURN
  nsExec::Exec `"$PowerShellPath" -NoProfile -NonInteractive -C "if (@(Get-CimInstance Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith('$INSTDIR\', 'CurrentCultureIgnoreCase') -and $$_.Path.EndsWith('\${APP_EXECUTABLE_FILENAME}')}).Count -gt 0) { exit 0 } else { exit 1 }"`
  Pop ${_RETURN}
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

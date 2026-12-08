!macro customInstall
  SetOutPath "$PLUGINSDIR"
  File /oname=vc_redist.x64.exe "${BUILD_RESOURCES_DIR}\vc_redist.x64.exe"
  ClearErrors
  ExecWait '"$PLUGINSDIR\vc_redist.x64.exe" /install /quiet /norestart' $0
  ${If} ${Errors}
    MessageBox MB_ICONSTOP "Unable to start Microsoft Visual C++ runtime setup. Please run setup again as an administrator."
    Abort
  ${EndIf}
  ${If} $0 == 3010
    SetRebootFlag true
  ${ElseIf} $0 != 0
  ${AndIf} $0 != 1638
    MessageBox MB_ICONSTOP "Microsoft Visual C++ runtime installation failed ($0). Install the runtime, then run setup again."
    Abort
  ${EndIf}
!macroend

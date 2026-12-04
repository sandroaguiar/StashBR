@echo off
rem Removes the helper registration. Then remove the extension in your browser and delete this folder.
for %%K in (
  "HKCU\Software\Google\Chrome\NativeMessagingHosts\com.stashbr.host"
  "HKCU\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.stashbr.host"
  "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.stashbr.host"
  "HKCU\Software\Chromium\NativeMessagingHosts\com.stashbr.host"
  "HKCU\Software\Vivaldi\NativeMessagingHosts\com.stashbr.host"
  "HKCU\Software\Mozilla\NativeMessagingHosts\com.stashbr.host"
) do reg delete %%K /f >nul 2>&1
echo StashBR helper unregistered. Remove the extension from your browser, then delete this folder.
pause

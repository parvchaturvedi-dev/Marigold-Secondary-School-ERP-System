@echo off
setlocal
title Restart MGPS ERP backend

echo Checking that the default WSL distribution can start...
wsl.exe --exec /bin/true
if errorlevel 1 (
  echo.
  echo The default WSL distribution could not start.
  echo Run "wsl --list --verbose" and check the distro marked with *.
  pause
  exit /b 1
)

echo.
echo Starting PostgreSQL, the active backend slot, and Caddy...
wsl.exe -u root -- bash -lc "systemctl start postgresql && if test -r /var/lib/mgps-erp/active-slot; then read -r slot < /var/lib/mgps-erp/active-slot && systemctl start mgps-erp-slot@${slot}.service && systemctl start caddy.service; else echo ERROR: Blue-green active slot is not configured.; exit 1; fi"
if errorlevel 1 (
  echo.
  echo Could not start PostgreSQL, active backend slot, or Caddy.
  echo Check in Ubuntu: sudo systemctl status postgresql caddy
  echo Check active slot: sudo cat /var/lib/mgps-erp/active-slot
  echo Check backend slots: sudo systemctl status "mgps-erp-slot@blue" "mgps-erp-slot@green" --no-pager
  echo Recent backend logs: sudo journalctl -u "mgps-erp-slot@blue" -u "mgps-erp-slot@green" -n 50 --no-pager
  pause
  exit /b 1
)

echo.
echo Starting the Cloudflare Tunnel connector...
wsl.exe -u root -- bash -lc "if systemctl cat cloudflared.service >/dev/null 2>&1; then systemctl start cloudflared.service && echo Cloudflare Tunnel connector started.; else echo ERROR: cloudflared.service is not installed.; exit 1; fi"
if errorlevel 1 (
  echo.
  echo Could not start the Cloudflare Tunnel connector.
  echo Check in Ubuntu: sudo systemctl status cloudflared --no-pager
  echo Recent connector logs: sudo journalctl -u cloudflared -n 50 --no-pager
  pause
  exit /b 1
)

echo.
echo Waiting for the Caddy API health check on port 8080...
wsl.exe -u root -- bash -lc "curl --retry 30 --retry-connrefused --retry-delay 2 --fail --silent --show-error http://127.0.0.1:8080/api/health | grep -q connected"
if errorlevel 1 (
  echo.
  echo The API proxy did not become healthy. Recent Caddy and backend logs:
  wsl.exe -u root -- journalctl -u caddy -u "mgps-erp-slot@blue" -u "mgps-erp-slot@green" -n 50 --no-pager
  pause
  exit /b 1
)

echo.
echo ERP API is healthy through Caddy: http://127.0.0.1:8080/api/health
echo systemd will restart the backend slot if it exits unexpectedly.
echo Keep WSL and the laptop awake for the public Cloudflare Tunnel to remain connected.
echo This window will stay open until you press a key.
pause

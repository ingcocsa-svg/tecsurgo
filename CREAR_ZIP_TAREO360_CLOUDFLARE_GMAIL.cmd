@echo off
setlocal EnableExtensions
cd /d "%~dp0"

echo ==================================================
echo TAREO360 - ZIP PARA CLOUDFLARE PAGES Y LOGIN GOOGLE
echo ==================================================
echo.

if not exist "package.json" (
  echo ERROR: Copia este CMD a la carpeta REGISTROS, donde esta package.json.
  goto :failed
)
if not exist ".env.local" (
  echo ERROR: No existe .env.local. Debe estar en la carpeta REGISTROS.
  goto :failed
)
findstr /B /C:"VITE_SUPABASE_URL=https://lzinqccixnlxjyghozyf.supabase.co" ".env.local" >nul
if errorlevel 1 (
  echo ERROR: La URL de Supabase no corresponde al proyecto TAREO360.
  goto :failed
)
findstr /B /C:"VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_" ".env.local" >nul
if errorlevel 1 (
  echo ERROR: Falta una clave publica VITE_SUPABASE_PUBLISHABLE_KEY valida.
  goto :failed
)
echo [OK] Variables publicas de Supabase encontradas.
echo.

echo [1/4] Verificando TypeScript...
call npm.cmd run check
if errorlevel 1 goto :build_failed

echo [2/4] Probando la logica...
call npm.cmd run test:logic
if errorlevel 1 goto :build_failed

echo [3/4] Compilando la version actual de Tareo360...
call npm.cmd run build
if errorlevel 1 goto :build_failed
if not exist "dist\index.html" (
  echo ERROR: No se creo dist\index.html.
  goto :failed
)

echo [4/4] Preparando ZIP con el contenido de dist...
powershell.exe -NoProfile -Command "$ErrorActionPreference = 'Stop'; $dest = Join-Path (Get-Location) 'Tareo360_Cloudflare_Login_Google.zip'; if (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Force }; Compress-Archive -Path '.\dist\*' -DestinationPath $dest -CompressionLevel Optimal; if (-not (Test-Path -LiteralPath $dest)) { throw 'No se creo el ZIP' }; Write-Host ('[OK] ZIP generado: ' + $dest)"
if errorlevel 1 goto :failed

echo.
echo EXITO. Sube Tareo360_Cloudflare_Login_Google.zip a
echo Cloudflare Pages - Direct Upload - Drag and drop.
echo NOTA: configura despues tu URL .pages.dev en Supabase Auth.
echo El login funcionara solo si Google OAuth esta configurado
echo y el perfil ha sido autorizado en la base de datos.
echo.
pause
exit /b 0

:build_failed
echo.
echo ERROR: Una verificacion o compilacion fallo.
echo No se generara un ZIP nuevo. Revisa el error arriba.
:failed
echo.
pause
exit /b 1

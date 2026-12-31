@echo off
setlocal
title Publicar servidor da NFS-e na Vercel
cd /d "%~dp0"
echo ==============================================================
echo   Servidor da NFS-e e do e-mail das propostas (JVM 11) - Vercel
echo   Na 1a vez: faca login e aceite criar o projeto "jvm-nfse".
echo ==============================================================
echo.
echo [1/3] Gerando api\nfse.mjs e api\email.mjs ...
node build.mjs || goto :erro
echo.
echo [2/3] Conferindo o login na Vercel ...
call npx.cmd --yes vercel@latest whoami >nul 2>nul
if errorlevel 1 (
  echo Abrindo o login da Vercel no navegador...
  call npx.cmd --yes vercel@latest login || goto :erro
)
echo.
echo [3/3] Publicando ...
call npx.cmd --yes vercel@latest deploy --prod || goto :erro
echo.
echo Pronto. Copie o endereco "Production" (https://....vercel.app) para
echo Parametros da Gestao - NFS-e - "Servidor da NFS-e (Vercel)".
pause
exit /b 0
:erro
echo.
echo [ERRO] A publicacao falhou. Veja a mensagem acima.
pause
exit /b 1

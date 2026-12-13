@echo off
chcp 65001 >nul
title DaVinciBot - Partage Public Simulateur RoboNexus
cd /d "%~dp0"
echo ====================================================================
echo   PARTAGE EN DIRECT DU SIMULATEUR ROBONEXUS (LIEN PUBLIC HTTPS)
echo ====================================================================
echo Demarrage du serveur local sur le port 8765...
start /B python server.py --port 8765 --no-browser
timeout /t 2 /nobreak >nul
echo.
echo Creation du tunnel public HTTPS (copiez l'URL https://....lhr.life ci-dessous dans Discord)...
echo Gardez cette fenetre ouverte tant que vos coequipiers testent le simulateur.
echo.
ssh -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -R 80:127.0.0.1:8765 nokey@localhost.run
pause

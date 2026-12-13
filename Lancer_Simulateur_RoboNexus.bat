@echo off
chcp 65001 >nul
title DaVinciBot - Simulateur RoboNexus
cd /d "%~dp0"
echo Lancement du Simulateur Tactique RoboNexus (DaVinciBot)...
python server.py
pause

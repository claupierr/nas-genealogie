@echo off
setlocal
title Genealogie
pushd "%~dp0"
if not exist "python\python.exe" goto absent
"python\python.exe" "windows\lanceur.py" %*
set CODE=%ERRORLEVEL%
if not %CODE%==0 pause
exit /b %CODE%

:absent
echo.
echo   Il manque des fichiers a cote de ce programme.
echo.
echo   Le ZIP n'est sans doute pas decompresse : fermez cette fenetre,
echo   faites un clic droit sur le ZIP, puis "Extraire tout...".
echo   Lancez ensuite le programme depuis le dossier extrait.
echo.
pause
exit /b 1

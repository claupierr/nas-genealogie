@echo off
setlocal
title Genealogie
pushd "%~dp0"
if not exist "bin\genealogie.exe" goto absent
"bin\genealogie.exe" lancer %*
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
echo   Deja extrait ? Un antivirus a pu retirer bin\genealogie.exe :
echo   voir LISEZ-MOI.txt.
echo.
pause
exit /b 1

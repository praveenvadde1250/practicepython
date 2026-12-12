@echo off
rem VUE Test Studio: start the Studio and open it in the browser. Double-click or run: start.cmd
cd /d "%~dp0"
if not exist node_modules (echo Run install.cmd first. & pause & exit /b 1)
node src\cli.ts start %*
pause

@echo off
rem VUE Test Studio: one-time install (Windows). Double-click or run: install.cmd
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Install Node.js 22.18 or later ^(LTS^) from https://nodejs.org, then run this again. & pause & exit /b 1)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)" || (echo Your Node.js is too old. Install Node.js 22.18 or later ^(LTS^) from https://nodejs.org, then run this again. & pause & exit /b 1)
echo Installing packages...
call npm install --no-fund --no-audit || (pause & exit /b 1)
echo Installing the Chromium browser for Playwright...
call npx playwright install chromium || (pause & exit /b 1)
node src\cli.ts init
echo.
echo Done. Start the Studio with start.cmd
pause

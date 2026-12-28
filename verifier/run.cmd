@echo off
rem One-click self-check (Windows): initial workspace must FAIL,
rem solution must PASS, mutants must be rejected, alt-correct accepted.
rem Requires Node >= 18, no third-party dependencies.
setlocal
cd /d "%~dp0.."
echo == candidate: workspace (initial, expected FAIL) ==
node verifier\verify.js workspace
echo.
echo == candidate: solution (expected PASS) ==
node verifier\verify.js solution
if errorlevel 1 exit /b 1
echo.
echo == mutation check (incomplete implementations must FAIL) ==
node verifier\mutation-check.js
exit /b %errorlevel%

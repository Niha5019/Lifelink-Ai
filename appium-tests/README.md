# LifeLink AI — Appium Mobile E2E Test Suite (`com.lifelink.mobile`)

Appium 2 + UiAutomator2 + WebdriverIO end-to-end test suite for the LifeLink AI Flutter Android application (`mobile/build/app/outputs/flutter-apk/app-debug.apk`), with automated 4-sheet Excel reporting via `exceljs`.

## Structure
- `package.json`: Dependencies (`webdriverio`, `exceljs`, `appium`, `appium-uiautomator2-driver`)
- `tests/app-tests.js`: Complete 310+ test case E2E suite covering Splash/Welcome, Auth/Registration, Forgot Password, Role Isolation, Request Blood Form (8x3 Blood Group x Urgency matrix), Emergency SOS confirmation, Nearby Donors filtering & direct request, Hospitals & Blood Banks directory, Live Map, AI Medical Report Scanner, AI Health Assistant, Rewards Flip Wallet, Edit Profile, Donor Acceptance & Eligibility, Patient OTP Confirmation Dialog, and Accessibility XML audits.
- `reports/LifeLinkAI_Appium_E2E_Report.xlsx`: Generated after execution with:
  1. `Executive Summary`
  2. `Detailed Test Cases`
  3. `Module-wise Results`
  4. `Failed Test Cases`

## Prerequisites & Running
1. Start the backend server (`LifeLinkAI/backend`):
   ```powershell
   cd ..\backend
   npm start
   ```
2. Start an Android Emulator or connect a physical Android device with USB debugging enabled and verify:
   ```powershell
   adb devices
   ```
3. Install dependencies and start Appium 2:
   ```powershell
   cd ..\appium-tests
   npm install
   npx appium
   ```
4. In another terminal, run the E2E suite:
   ```powershell
   cd LifeLinkAI\appium-tests
   npm test
   ```
   Optional environment overrides:
   - `APPIUM_HOST` (default `127.0.0.1`)
   - `APPIUM_PORT` (default `4723`)
   - `ANDROID_UDID` / `ANDROID_DEVICE_NAME`
   - `APP_APK_PATH` (default `mobile/build/app/outputs/flutter-apk/app-debug.apk`)
   - `API_BASE_URL` (default `http://127.0.0.1:5000/api`)

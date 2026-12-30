# ERP Auto Link Agent

Node.js project for the ERP Auto Link Agent. **Phase 1 is complete and Phase 2 Google Sheets modules are implemented**: resolving a worksheet by GID, reading columns C and D, and updating one requested cell in column F with dry-run enabled by default. Live access has not yet been verified because service account credentials are not configured. ERP automation and scheduled deployment remain later phases.

## Requirements

- Node.js 20 or newer
- npm

## Setup

```sh
npm install
```

Copy `.env.example` to `.env` for local configuration. Keep credentials out of source control. Set `GOOGLE_SERVICE_ACCOUNT` to service account JSON and share the spreadsheet with its `client_email` as an Editor. Prefer a secure environment variable or GitHub Secret; do not add a service account key file to the repository.

## Run and check

```sh
npm run check
npm start
```

`npm start` reports configuration and exits without connecting to external services. `npm run sheets:dry-run` reads columns C and D and logs the rows without changing the spreadsheet. Consecutive time cells under a vertically merged class code are retained as separate `classTimeSlots` for that class, with the class code's source row preserved for later column F updates. A manual GitHub Actions workflow runs this command with the `GOOGLE_SERVICE_ACCOUNT` repository secret. The Sheets functions are available from `src/sheets/reader.js` and `src/sheets/writer.js`. The writer defaults to dry-run and only writes a single F cell when called with `dryRun: false`. The implementation uses Node.js built-in crypto and fetch, so it adds no external package dependency.

Run `npm test` for the independent matching and URL validation checks. Exact matches preserve one link per ERP time row; a two-shift class is formatted as two labeled lines (`Ca sáng` and `Ca chiều`) for its column F cell.

`npm run erp:check` is the manual Phase 3 browser check. It opens the configured ERP URL, signs in to AWS Cognito with `COGNITO_USERNAME` and `COGNITO_PASSWORD`, waits up to `OTP_WAIT_SECONDS` (default 180, maximum 300) for a 6-digit `/otp 123456` reply from the authorized private Telegram chat when MFA appears, then fills the ERP application login with `ERP_USERNAME` and `ERP_PASSWORD`. The bot token and chat ID are required GitHub Secrets. The OTP is not logged and its Telegram message is deleted on a best-effort basis. The workflow is manual only; it does not search classes or change the spreadsheet.

## Configuration reserved for later phases

| Variable | Purpose |
| --- | --- |
| `ERP_URL` | ERP browser entry URL: `https://erp-tutor-city.vuihoc.vn/tutor/operational-class` |
| `ERP_USERNAME` / `ERP_PASSWORD` | ERP credentials |
| `GOOGLE_SERVICE_ACCOUNT` | Service account JSON supplied securely at runtime |
| `SPREADSHEET_ID` | Target spreadsheet ID |
| `SHEET_GID` | Worksheet numeric GID, resolved through Sheets API |
| `DRY_RUN` | Defaults to `true`; no cell is changed in this mode |
| `LOG_LEVEL` | `debug`, `info`, `warn`, or `error` |

## Planned modules

- `src/sheets`: GID-based worksheet reading and column F writing (Phase 2)
- `src/erp`: browser, login, navigation, search, and clipboard (Phases 3–5)
- `src/services`: strict matching and synchronization (Phases 4–5)
- `src/utils`: logging and validation

Live Sheets access needs valid service account credentials and spreadsheet sharing. The supplied ERP screenshot identifies the operational-class page, but exact filter controls and the ClassIn Copy action still need confirmation during Phase 3 browser inspection.

# ERP Auto Link Agent

Node.js project for the ERP Auto Link Agent. It reads class codes and time slots from columns C and D, signs in to the ERP, and writes ClassIn links to column F. Daily scheduled sync is configured for 08:30 and 13:30 Vietnam time.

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

Run `npm test` for the independent matching, date, search, clipboard, Sheets parser, sync retry, Telegram OTP/fallback, and URL validation checks. Exact matches preserve one link per ERP time row; a two-shift class is formatted as two labeled lines (`Ca sáng` and `Ca chiều`) for its column F cell. A class is left unchanged unless its exact code and every expected time slot match uniquely and every copied link is a valid `https://` or `classin://www.eeo.cn/enterclass` URL.

`npm run erp:check` signs in and opens the allocation screen without editing the Sheet. `npm run erp:sync` reads the Sheet, signs in to AWS Cognito with `COGNITO_USERNAME` and `COGNITO_PASSWORD`, waits up to `OTP_WAIT_SECONDS` (default 180, maximum 300) for a 6-digit `/otp 123456` reply from the authorized private Telegram chat when MFA appears, then signs in to the ERP with `ERP_USERNAME` and `ERP_PASSWORD`. It opens advanced search, verifies today's date in the `Asia/Ho_Chi_Minh` timezone, selects allocation status `Đã phân bổ`, and searches each Sheet class code. It copies the unique link for each matching time slot and updates only that class's F cell. Failed or ambiguous matches leave F unchanged.

If a class lookup fails or returns `NOT_FOUND`, `erp:sync` retries it once automatically. When any class still fails (or a fatal error occurs), it saves a masked failure screenshot and notifies the configured private Telegram chat with error details and buttons to view the log or open the GitHub Actions workflow to re-run manually (including copyable `retry_classes` codes). While the run is still open, it waits up to `RETRY_WAIT_SECONDS` (default 120, `0` disables waiting) for `/retry`, `/retry CODE1,CODE2`, or `/skip` to re-run failed classes in the same browser session.

The `ERP daily ClassIn link sync` workflow runs daily at 08:30 and 13:30 in `Asia/Ho_Chi_Minh`. Scheduled runs write verified links (`DRY_RUN=false`). A manual run defaults to dry-run; select `false` only when you want that manual run to write, and optionally pass `retry_classes` to re-run only specific class codes. If Cognito requests MFA, the workflow waits for `/otp 123456` from the configured private Telegram chat.

## Configuration

| Variable | Purpose |
| --- | --- |
| `ERP_URL` | ERP browser entry URL: `https://erp-tutor-city.vuihoc.vn/tutor/operational-class` |
| `ERP_USERNAME` / `ERP_PASSWORD` | ERP credentials |
| `COGNITO_USERNAME` / `COGNITO_PASSWORD` | AWS Cognito credentials |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` | Telegram bot token and authorized private chat ID for OTP and failure fallback |
| `OTP_WAIT_SECONDS` | Wait window for Cognito MFA code via Telegram (default `180`, range `30`–`300`) |
| `RETRY_WAIT_SECONDS` | Wait window for `/retry` or `/skip` via Telegram when a class fails (default `120`, `0` disables wait) |
| `RETRY_CLASSES` | Optional comma/space-separated list of class codes to process |
| `GOOGLE_SERVICE_ACCOUNT` | Service account JSON supplied securely at runtime |
| `SPREADSHEET_ID` | Target spreadsheet ID |
| `SHEET_GID` | Worksheet numeric GID, resolved through Sheets API |
| `DRY_RUN` | `true` prevents Sheet writes; scheduled workflow sets `false`, manual workflow defaults to `true` |
| `LOG_LEVEL` | `debug`, `info`, `warn`, or `error` |

## Modules

- `src/sheets`: GID-based worksheet reading and column F writing
- `src/erp`: browser, Cognito/ERP login, Telegram OTP, navigation, date search, and clipboard
- `src/services`: strict code/time matching and synchronization
- `src/utils`: logging and HTTPS ClassIn URL validation

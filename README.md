# HisaabBook — Browser Demo

A public demonstration copy of HisaabBook. The original interface and accounting screens are retained, while Google Apps Script, Google Sheets, email OTP login, and workspace invitations are removed.

## What this edition does

- Saves workspaces, accounts, journal entries, journal lines, and comments in the visitor's browser using **IndexedDB**.
- Does not send accounting records to a server or to the site owner.
- Works offline after the app has been opened online once and its service worker has cached the files.
- Supports JSON backup export and import.
- The income–expense statement includes a five-level interactive ring chart: type, category levels 1–3, and individual accounts. Hover, keyboard-focus, or tap a segment to view its name, full category path, amount, and share.
- Keeps separate workspaces in the same browser profile.

## Important limitations

- Data belongs to the current browser profile and website origin. It does not sync between devices or browsers.
- Clearing site data, browser storage, or the browser profile can delete records. Export backups regularly.
- The app does not encrypt the local database. This is a demonstration, not a secure production accounting system. Do not enter real, confidential, or sensitive financial data.
- GitHub Pages hosts only the static app files; it is not a database for this app.

## Test locally

Use a local web server rather than opening `index.html` directly, so the service worker can be tested:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000> in your browser. Create a workspace, create accounts, record balanced journal entries, and review History → Statements. Refresh the page to confirm that data persists.

## Publish with GitHub Pages

1. Create a public repository named `HisaabBook-Browser-Demo` on GitHub.
2. Upload **the contents of this folder** to the repository root (not the folder as a nested directory).
3. Open **Settings → Pages**.
4. Under Build and deployment, choose **Deploy from a branch**.
5. Choose branch `main` and folder `/(root)`, then Save.
6. Open the Pages URL GitHub provides. Test creating a workspace, refreshing, exporting a backup, and reopening the site offline.

## Files

- `index.html` — page shell
- `styles.css` — original HisaabBook styles
- `app.js` — original HisaabBook interface, adapted for local storage
- `storage.js` — IndexedDB data layer and local API adapter
- `service-worker.js` — offline app-shell cache
- `manifest.webmanifest` — installable web-app metadata

The original Google Apps Script backend (`Code.gs`) is intentionally not included in this browser-only edition.


## Updated statements and chart

The income–expense chart now has five rings from inner to outer: type, category level 1, category level 2, category level 3, and individual account. Hover, keyboard-focus, or click/tap a segment for its name, full hierarchy, amount and percentage.

Account History → Accounts → Category hierarchy shows five groups with current balances: Assets (including Cash and Bank), Liabilities, Person Accounts, Income, and Expenses. The period comparison remains in the Income–Expense statement. Balance sheet and trial-balance statements include history from 1 January 1900 onward. Amounts are accumulated in integer paise to avoid floating-point drift. Credit balances in cash/bank accounts are presented as overdraft liabilities; zero-net accounts are omitted from trial balance rows. Income–expense statements display the selected date range.


## Trial balance account scope

- **Non-person:** Asset, Cash and Bank, and Liability accounts only. Income and Expense accounts are excluded from this view.
- **Person:** Person Account ledgers only.
- The all-account trial-balance check still includes every account kind, including Income and Expense, so the overall ledger check remains complete.


### Account list (latest update)

The Accounts tab shows five account kinds (Asset, Liability, Person Account, Income and Expense) as nested Kind → Level 1 → Level 2 → Level 3 → Account groups. Each account row displays its current debit/credit balance. The account list no longer offers a comparison table or trial-balance table view.

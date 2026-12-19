# hello-sheets

A minimal gas-sim project that reads and writes cells in a Google Sheet. The code in `files/` is plain Google Apps Script: it would run unchanged in the Apps Script editor.

```
hello-sheets/
├── gas.config.js     # enables SpreadsheetApp
└── files/
    ├── Code.js       # main(): reads A1, writes A1 to A3
    └── Utils.js      # helpers, sharing the global scope with Code.js
```

## Run it

1. Set up Google credentials as described in the [main README](../../README.md#google-credentials).
2. Open `files/Code.js` and replace `YOUR_SPREADSHEET_ID` with the ID of a spreadsheet you own. Use a throwaway one: the example overwrites cells A1 to A3.
3. From the repository root, install and build once:

   ```bash
   npm ci
   npm run build
   ```

4. Then, from this folder:

   ```bash
   npm run auth    # gas-sim auth: sign in with Google, once
   npm start       # gas-sim run main
   ```

Inside the monorepo the example uses the local build of gas-sim. To use it as a standalone project, copy the folder and replace `"gas-sim": "*"` with `"gas-sim": "latest"` in `package.json`, or start fresh with `npx create-gas-script my-project`.

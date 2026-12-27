# Backing up, cleaning and moving the database

Run these on your own computer, from this repository (`npm install` first). A service-account key opens the whole
database: keep it off Git, chat and email, and delete it when you are done.

Get a key: [Firebase console](https://console.firebase.google.com) → the project → ⚙ Project settings →
Service accounts → **Generate new private key**. Save the current project's as `old-key.json` and the company's as
`company-key.json` in this folder (names ending `-key.json` are ignored by Git).

## 1. Back up (changes nothing)

```bash
npm run db:backup -- --key old-key.json
```

This writes every document and sign-in account to `backups/<project>-<time>/`. It holds children's names: copy it
somewhere private and safe. Check the counts it prints against what you expect.

## 2. Clean the sample records

```bash
npm run db:cleanup -- --key old-key.json --backup backups/<folder>            # only lists
npm run db:cleanup -- --key old-key.json --backup backups/<folder> --delete   # removes what was listed
```

Read the list before adding `--delete`. It removes:
- the seeded children (`scripts/sampleRoster.ts`) that are unchanged and were never used, with their sign-ins;
- the old `classes` collection, which the app no longer reads;
- extra schools that nothing points to.

A seeded child that **was** used (stars, readings, a PIN) is listed and kept. If those were only demos, add
`--include-used-sample` to remove them and their records.

Not removed: the seeded teacher, headmaster and superadmin **accounts** (you may be signing in with them; remove
unwanted teachers in the app or the Firebase console), the built-in `lessons`, and anything added in the app.

It refuses to run without a complete backup of the same project taken in the last 24 hours. To undo:
`npm run db:restore -- --key old-key.json --backup backups/<folder> --write --merge`.

After cleaning, do not run `npm run seed:students` or `seed:firebase` on this database: they add the samples again.

## 3. Move to the company's Firebase project

Set the new project up once, in the console:
1. Create the project (under the company's Google account).
2. Authentication → Sign-in method → enable **Email/Password**. Authentication → Settings → Authorized domains →
   add `pathanashakthi.221blabs.com` and any other address the site uses.
3. Firestore Database → Create database, production mode, a region near the schools (`asia-south1`, Mumbai).
4. Deploy the rules and indexes: `npx firebase-tools deploy --only firestore --project <new-id>`.
5. Project settings → add a **Web app** and note its config.

Take a fresh backup after cleaning, then copy it across. To keep staff passwords, copy the **old** project's
Authentication → Users → ⋮ → *Password hash parameters* into `hash.json` (the text as shown).

```bash
npm run db:restore -- --key company-key.json --backup backups/<folder>                              # only counts
npm run db:restore -- --key company-key.json --backup backups/<folder> --hash-config hash.json --write
```

Without the hash parameters, staff use **Forgot password** once. Children sign in as before.

## 4. Point the apps at it

Choose a quiet time: work recorded in the old project after the backup is not copied, and everyone signs in again.

1. Vercel → the project that owns the domain (`221b-labs-admin/pathana-shakthi`) → Settings → Environment
   Variables: replace all six `VITE_FIREBASE_*` values, `FIREBASE_PROJECT_ID` and `FIREBASE_SERVICE_ACCOUNT_JSON`.
2. Redeploy (the web values are built into the site).
3. Sign in as a teacher and as a child and check classes, books and progress.
4. Android app: set the new project's `VITE_FIREBASE_API_KEY` and `VITE_FIREBASE_PROJECT_ID` in its `.env` and
   defaults (see its README), then build a new version. Old installs cannot sign in once the site has moved.

Keep the old project unchanged until the new one has been used for a while.

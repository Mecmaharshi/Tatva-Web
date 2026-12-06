# Personal web app

A single-user web app on this laptop for work items, study sessions and backups. The requirements are in `Personal web app v1 requirements and M1 data model (v0.1) (export).md`, and the decisions are in [docs/decisions/](docs/decisions/).

Status: M1 (work items), M2 (backups), M3 (study timer), M4 (reports) and M5 (charts) are built. Work items: contexts, projects and tasks, with the Inbox, Due, Waiting and Done today views. Study: a countdown or stopwatch per session, against subjects you manage, with weekly reports of planned vs actual time and daily totals, a 12-month heatmap and weekly trend charts. Backups: encrypted daily snapshots to your Google Drive accounts, once you finish [Backups to Google Drive](#backups-to-google-drive). The app opens without a password.

## First-time setup

You need Python 3.14, Node 24 and the laptop's PostgreSQL 18. Run these in PowerShell from the repository root.

1. Create the database role, the app's database, and `backend\.env`. The script asks for the `postgres` user's password, which it doesn't store.

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\create-database.ps1
   ```

2. Set up the backend and create the tables:

   ```powershell
   py -3.14 -m venv backend\.venv
   backend\.venv\Scripts\python -m pip install -r backend\requirements.txt
   cd backend
   .venv\Scripts\python -m alembic upgrade head
   cd ..
   ```

3. Build the frontend:

   ```powershell
   cd frontend; npm ci; npm run build; cd ..
   ```

4. Start the server at every login:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
   ```

   Open the shortcut it creates to start the server now, then go to <http://127.0.0.1:8000>. The server logs to `backend\logs\server.log`.

## After changing code

The server keeps running the code it started with. To pick up changes:

```powershell
# Stop the server
Get-NetTCPConnection -State Listen -LocalPort 8000 | ForEach-Object { Stop-Process -Id $_.OwningProcess }
# Apply migrations and rebuild the frontend
cd backend; .venv\Scripts\python -m alembic upgrade head; cd ..
cd frontend; npm run build; cd ..
```

Then open the Startup shortcut again. To stop starting the server at login, run `scripts\install-autostart.ps1 -Remove`.

## Backups to Google Drive

The app encrypts a snapshot of all your contexts, projects, tasks, subjects and study sessions and uploads it once a day to each connected Google account, into a Drive folder named "Personal web app backups" (ADR 0007). Each account keeps 14 daily and 6 monthly snapshots. Backups run only while the server runs.

### One-time Google setup (about 15 minutes)

1. Open <https://console.cloud.google.com> and create a project. Any name works.
2. Under **APIs & Services > Library**, find **Google Drive API** and click **Enable**.
3. Under **Google Auth Platform**, set up the consent screen. Choose the **External** audience, give the app a name, and use your own email address for support and contact. Under **Data Access**, add the scope `.../auth/drive.file`; it lets the app see only the files it creates.
4. Under **Audience**, click **Publish app** so that its status is **In production**. While an app is in "Testing", Google ends its sign-ins after 7 days, and daily backups would stop.
5. Under **Clients**, create a client with the application type **Desktop app**. Copy its client ID and client secret into `backend\.env`:

   ```
   APP_GOOGLE_CLIENT_ID=...apps.googleusercontent.com
   APP_GOOGLE_CLIENT_SECRET=GOCSPX-...
   ```

6. Restart the server, and open **Backups** in the app's sidebar:
   1. Click **Create backup key**, then **Print**, and keep the printout in your emergency kit. Without this key, no backup can be read on any laptop.
   2. Click **Connect a Google account** and sign in. Do it again for a second account, so that losing one account doesn't lose your backups. If Google warns that it hasn't verified the app, it is your own app: continue.
   3. Click **Back up now**, then **Backups in Drive** for each account, and **Test restore** the newest backup. A backup counts only once a restore from it has been tested.

Google sends you back through `http://127.0.0.1:8000`, so the backend must be running on port 8000 when you connect an account, in development too.

### Restoring

- **On this laptop:** on the Backups page, open **Backups in Drive** for an account and click **Restore** on a snapshot. The app first saves the current data to `backend\backups\`, and that copy can itself be restored under **Restore from a file**.
- **On a new laptop:** do the first-time setup above and the Google setup in `backend\.env`. On the Backups page, enter the key from your emergency kit, connect an account, and restore from **Backups in Drive**. If the Google Cloud project is gone, download a snapshot from the Drive folder by hand and use **Restore from a file**.

**Export** on the Backups page downloads everything as readable, unencrypted JSON.

## Development

Run the backend and the frontend dev server in two terminals, then open <http://localhost:5173>:

```powershell
cd backend; .venv\Scripts\python -m uvicorn app.main:app --reload
```

```powershell
cd frontend; npm run dev
```

Both servers reload when you save. The dev backend uses the same port as the server started at login, so stop that one first (see above).

Run Python tools as `python -m <tool>`. This laptop's Application Control blocks the `.exe` launchers in `backend\.venv\Scripts\`.

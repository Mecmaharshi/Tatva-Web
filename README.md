# Personal web app

A single-user web app on this laptop for work items, study sessions and backups. The requirements are in `Personal web app v1 requirements and M1 data model (v0.1) (export).md`, and the decisions are in [docs/decisions/](docs/decisions/).

Status: M0 is done. The server runs, you can sign in, and the signed-in page is empty.

## First-time setup

You need Python 3.14, Node 24 and the laptop's PostgreSQL 18. Run these in PowerShell from the repository root.

1. Create the database role, the app and test databases, and `backend\.env`. The script asks for the `postgres` user's password, which it doesn't store.

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\create-database.ps1
   ```

2. Set up the backend, create the tables, and choose the app login password:

   ```powershell
   py -3.14 -m venv backend\.venv
   backend\.venv\Scripts\python -m pip install -r backend\requirements-dev.txt
   cd backend
   .venv\Scripts\python -m alembic upgrade head
   .venv\Scripts\python -m app.cli set-password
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

   Open the shortcut it creates to start the server now, then go to <http://127.0.0.1:8765>. The server logs to `backend\logs\server.log`.

## After changing code

The server keeps running the code it started with. To pick up changes:

```powershell
# Stop the server
Get-NetTCPConnection -State Listen -LocalPort 8765 | ForEach-Object { Stop-Process -Id $_.OwningProcess }
# Apply migrations and rebuild the frontend
cd backend; .venv\Scripts\python -m alembic upgrade head; cd ..
cd frontend; npm run build; cd ..
```

Then open the Startup shortcut again. To stop starting the server at login, run `scripts\install-autostart.ps1 -Remove`.

To change the login password, run `.venv\Scripts\python -m app.cli set-password` in `backend\`. This signs out every session.

## Tests

Tests don't run automatically. Run them in `backend\` with `.venv\Scripts\python -m pytest`, and in `frontend\` with `npm test`. If you want them to run before every commit, enable the optional hook with `git config core.hooksPath .githooks`.

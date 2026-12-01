# Deploying Algora on PythonAnywhere

Algora runs as **one Flask service**: it serves the API (`/api/...`) and the built
frontend (`static/dist`). No Vite, no Node server in production.

## First-time setup (PythonAnywhere)

All commands run in the PythonAnywhere **Bash console** unless noted.

### 1. Clone and check out the deploy branch

```bash
cd ~
git clone https://github.com/AyeNyeinSan22/Algora.git
cd Algora
git checkout deploy
```

### 2. Virtualenv + Python dependencies

```bash
mkvirtualenv --python=3.12 algora     # use any python3.x your account offers
pip install -r backend/requirements.txt
```

### 3. Build the frontend

PythonAnywhere has no system Node. Install it once in the conda base environment:

```bash
conda install -y -c conda-forge nodejs
bash scripts/build_for_deploy.sh
```

The script runs `npm ci` + `npm run build` (the `prebuild` step syncs
`backend/seeds/lessons_seed.json` → `frontend/public/data/`) and prints where the
output landed: `~/Algora/static/dist/`.

Alternative: run `bash scripts/build_for_deploy.sh` on your own machine and upload
the resulting `static/dist/` folder with the **Files** tab.

### 4. Environment variables

In the **Web tab → Environment variables** (mirror the same values in the WSGI file, step 5):

```
SECRET_KEY=<long random string>     # generate: python3 -c "import secrets; print(secrets.token_hex(32))"
ADMIN_PASSWORD=<password for the admin login>
DATABASE_PATH=/home/<username>/Algora/backend/game.db
```

Leave `FLASK_DEBUG` **unset**. With `FLASK_DEBUG` off the app refuses to start
without `SECRET_KEY`, and seeds refuse to run without `ADMIN_PASSWORD`.

### 5. WSGI configuration file

Web tab → **WSGI configuration file**, replace the contents with:

```python
import os
import sys

PROJECT_DIR = '/home/<username>/Algora'
sys.path.insert(0, PROJECT_DIR)

# Same values as the Web tab environment variables.
os.environ['SECRET_KEY'] = '<same secret>'
os.environ['ADMIN_PASSWORD'] = '<same password>'
os.environ['DATABASE_PATH'] = PROJECT_DIR + '/backend/game.db'

from backend.wsgi import application
```

### 6. Seed the database once

```bash
cd ~/Algora
export SECRET_KEY='<same secret>' ADMIN_PASSWORD='<same password>'
python3 -m backend.seed
```

Safe to re-run: it never deletes users, points or purchases.

### 7. Go live

Web tab:

1. Code directory: `/home/<username>/Algora`
2. Click **Reload**
3. Click **"Run until 3 months from today"** (free apps must be renewed this way)

Then open `https://<username>.pythonanywhere.com`.

## Updating a deployment

```bash
cd ~/Algora && git pull
# if backend/requirements.txt changed:  pip install -r backend/requirements.txt
# if anything under frontend/ changed:   bash scripts/build_for_deploy.sh
```

Click **Reload** in the Web tab. No re-seed needed.

## Post-deploy checklist

- [ ] `/` loads the game from Flask (built assets, no Vite dev server)
- [ ] Register + log in; session cookie is `Secure; HttpOnly; SameSite=Lax`
- [ ] Quiz: questions load, submit grades, HUD points update
- [ ] Canteen buy deducts points and the balance never goes negative
- [ ] `/admin` loads; log in as `admin` with `ADMIN_PASSWORD`
- [ ] Unknown `/api/...` returns JSON 404; an unknown page path returns the app shell
- [ ] Browser console: no 404s for `/static/dist/assets/...`, avatar images, `py-worker.js`

## Database backup

SQLite lives at `backend/game.db`. From the Bash console:

```bash
mkdir -p ~/backups
sqlite3 ~/Algora/backend/game.db ".backup '/home/<username>/backups/game-$(date +%Y%m%d-%H%M).db'"
```

Download the file with the **Files** tab. Run this before any deploy that touches the schema.

## Render / Railway note

Both hosts can run the same entry point (`backend.wsgi:application`, build command
`bash scripts/build_for_deploy.sh`), but their **free-tier disks are ephemeral**:
every redeploy or restart resets the disk and wipes `backend/game.db`, so users,
points and purchases disappear. Use a paid persistent disk, back the database up to
external storage after every change, or move to PostgreSQL before relying on either.

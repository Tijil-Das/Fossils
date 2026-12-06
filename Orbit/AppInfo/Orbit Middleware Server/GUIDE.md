# Orbit Middleware — Complete Server Setup Guide

---

## What is this and why does it exist?

Right now, the Orbit Electron app writes data directly to Turso (your cloud
database). To do that, it needs a Turso "write token" — a secret key that
gives permission to write data. The problem: that token is stored on the
user's machine, which is a security risk.

The fix is a **middleware server** — a small program running on a VPS (a
computer you rent from Hetzner) that sits between the Electron app and Turso.

Here is the flow after this setup:

```
Electron App  →  Your VPS Server  →  Turso Database
               (holds the secret)
```

- The Electron app sends write requests to YOUR server over the internet
- YOUR server holds the Turso secret token (never the user's machine)
- YOUR server forwards the write to Turso and sends the result back

The middleware also checks that every request is coming from a real logged-in
Orbit user (using the Supabase login token the app already has).

---

## Files in this folder

| File | What it is |
|------|-----------|
| `GUIDE.md` | This guide |
| `Caddyfile` | Config for Caddy (the program that handles HTTPS) |
| `orbitWriteClient.js` | Code to paste into the Electron app |
| `middleware/package.json` | Lists the Node.js packages the server needs |
| `middleware/.env.example` | Template for your secrets file |
| `middleware/ecosystem.config.js` | Config for PM2 (the program that keeps the server alive) |
| `middleware/src/server.js` | Entry point — this is what starts the server |
| `middleware/src/app.js` | The actual routes: `/health`, `/write`, `/batch` |
| `middleware/src/auth.js` | Checks the user's Supabase login token |
| `middleware/src/turso.js` | Manages the connection(s) to Turso |
| `middleware/src/databases.js` | **Your main config** — add/remove databases and tables here |
| `middleware/src/validate.js` | Safety check — blocks dangerous SQL before it reaches Turso |
| `middleware/src/tokenRotator.js` | Automatically rotates Turso write tokens every 7 days |

---

## Glossary (plain English)

**VPS** — A computer you rent in a data center. Hetzner CX23 costs ~$5/month.
You don't physically touch it — you control it by typing commands over SSH.

**SSH** — A way to open a terminal (command line) on a remote computer over
the internet. You type `ssh root@IP_ADDRESS` and then you're controlling the
server as if you were sitting in front of it.

**Terminal / Command line** — The black window where you type commands.
On Windows: search for "PowerShell" or install Windows Terminal.
On Mac: search for "Terminal" in Spotlight.

**Node.js** — The runtime that executes your middleware JavaScript code.
Think of it like a JavaScript engine that runs outside the browser.

**PM2** — A program that runs your server in the background and automatically
restarts it if it crashes or the VPS reboots. Without PM2, your server would
stop the moment you close your SSH terminal.

**Caddy** — A program that receives requests from the internet on port 443
(HTTPS) and forwards them to your server running on port 3000 (local only).
It also automatically gets a free TLS certificate (the padlock in browsers)
from Let's Encrypt — you don't have to do anything for this.

**TLS certificate / HTTPS** — The encryption that makes requests secure in
transit. Caddy handles this for free automatically.

**JWT (JSON Web Token)** — After a user logs in with Supabase, Supabase gives
them a long encoded string (the token). This token proves who the user is.
The Electron app sends this token with every request to the middleware, and the
middleware verifies it before doing anything. This way only real logged-in Orbit
users can trigger writes.

**Supabase JWT Secret** — A secret key used to verify that a JWT token is
genuine and wasn't tampered with. Found in your Supabase dashboard. The
middleware uses this to verify tokens without contacting Supabase on every
request.

**Environment variables (.env file)** — A file on the server that stores
secrets (tokens, URLs, passwords). Your Node.js code reads from this file at
startup. It is never committed to git — it stays on the server only.

**git / GitHub** — Git is a version control system. GitHub hosts your code
online. The server clones (downloads) your code from GitHub, and whenever you
update your code, you push to GitHub and then run `git pull` on the server.

**pm2 reload** — Restarts the server with new code, without dropping any
requests that are currently being handled (zero-downtime restart).

---

## Before you start — checklist

You need all of these before following this guide:

- [ ] Hetzner CX23 server created — you have the IP address and root password
      (Hetzner emails you the password when the server is created)
- [ ] A domain or subdomain pointed at the server IP
      e.g. `api.yourdomain.com` → create an **A record** in your DNS provider
      (wherever you bought your domain) pointing to the server's IP address
- [ ] Your Turso write token(s)
      Found in: Turso Dashboard → your database → Connect → Auth Token
- [ ] Your Turso database URL(s)
      Found in: Turso Dashboard → your database → Connect → libsql URL
- [ ] Your Supabase JWT Secret
      Found in: Supabase Dashboard → Project Settings → API → JWT Secret
- [ ] A GitHub account and git installed on your local machine

**Estimated time: ~45 minutes**

---

## Part 0 — Understanding the multi-database setup

Orbit uses more than one Turso database. The middleware supports any number.
They are configured in two places that you keep in sync:

**`middleware/src/databases.js`** — the code file where you name each database
and list which tables it's allowed to write to.

**`.env` file on the server** — where you put the actual secret URL and token
for each database.

When the Electron app wants to write something, it sends a request that says
which database and which table — for example `"db": "main"`. The middleware
looks up `"main"` in `databases.js`, fetches the matching token from `.env`,
and forwards the write to Turso.

---

## Part 1 — Prepare your code on your local machine

Do all of Part 1 on **your own computer**, not the server.

### Step 1.1 — Create a .gitignore file

Inside the `middleware/` folder, create a plain text file named `.gitignore`
(note the dot at the start, no extension) with exactly this content:

```
node_modules/
.env
*.log
```

This prevents your secrets and unnecessary files from being uploaded to GitHub.

### Step 1.2 — Create a private GitHub repository

1. Go to https://github.com/new
2. Name it `orbit-middleware`
3. Set visibility to **Private**
4. Do NOT check "Add a README" — leave everything else unchecked
5. Click "Create repository"

### Step 1.3 — Fill in your database name before pushing

Before pushing to GitHub, open `middleware/src/databases.js` on your local
machine and find this line:

```js
tursoDbName: 'your-actual-turso-db-name',
```

Replace `your-actual-turso-db-name` with your real Turso database name.
To find it: Turso Dashboard → your database → the name shown at the top.
It is also visible in the libsql URL — e.g. `libsql://orbit-main-myorg.turso.io`
means the database name is `orbit-main`.

### Step 1.4 — Push your code to GitHub

Open a terminal on your local machine. Navigate to the folder that contains
this guide, then go into the middleware folder:

```bash
cd path/to/this-folder/middleware
```

Then run these commands one by one:

```bash
git init
git add .
git commit -m "initial middleware"
git remote add origin https://github.com/YOUR_USERNAME/orbit-middleware.git
git branch -M main
git push -u origin main
```

Replace `YOUR_USERNAME` with your actual GitHub username.

If asked for a password, GitHub no longer accepts passwords — you need a
Personal Access Token. Go to: GitHub → Settings → Developer Settings →
Personal Access Tokens → Tokens (classic) → Generate new token.
Give it "repo" scope. Use that token as your password.

---

## Part 2 — Log into the server and secure it

### Step 2.1 — Open a terminal and SSH in

On Windows: open PowerShell
On Mac: open Terminal

Type:

```bash
ssh root@YOUR_SERVER_IP
```

Replace `YOUR_SERVER_IP` with the actual IP from Hetzner.

It will ask "Are you sure you want to continue connecting?" — type `yes` and
press Enter.

Then it asks for a password — use the root password from Hetzner's email.

You are now controlling the server. Every command you type runs on the server,
not your own machine.

### Step 2.2 — Change the root password

The Hetzner-provided password was sent over email. Change it now:

```bash
passwd
```

Type a new strong password, press Enter. Type it again to confirm.
Write this password down somewhere safe — if you lose it, recovering access
is painful.

### Step 2.3 — Update the system's software

```bash
apt update && apt upgrade -y
```

This downloads and installs the latest security patches. Takes 2-3 minutes.
If a purple screen appears asking about config files, press Enter to keep
the default.

### Step 2.4 — Create a non-root user

Running everything as `root` is dangerous — a bug or hack could destroy the
whole system. Create a separate user called `orbit` for running the app:

```bash
adduser orbit
```

It will ask for a password. Set a strong one. For all other questions (Full
Name, Room Number, etc.) just press Enter to leave them blank.

Now give this user permission to run admin commands when needed:

```bash
usermod -aG sudo orbit
```

### Step 2.5 — Set up the firewall

The firewall controls which kinds of internet traffic can reach your server.
You want to allow only SSH (so you can log in), HTTP (port 80, for Caddy),
and HTTPS (port 443, for real traffic). Block everything else.

```bash
apt install ufw -y
ufw default deny incoming
ufw default allow outgoing
ufw allow ssh
ufw allow 80
ufw allow 443
ufw enable
```

When it asks "Proceed with operation?" type `y` and press Enter.

Verify it looks right:

```bash
ufw status
```

You should see 22 (SSH), 80, and 443 listed as ALLOW.

### Step 2.6 — Switch to the orbit user

For the rest of this guide, run everything as the `orbit` user (not root):

```bash
su - orbit
```

Your terminal prompt changes to show `orbit@...`. Good.

---

## Part 3 — Install Node.js 20

Node.js is the engine that runs your middleware JavaScript code.
We use nvm (Node Version Manager) to install it, which makes it easy to
upgrade Node versions later.

### Step 3.1 — Install nvm

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
```

### Step 3.2 — Activate nvm in your current session

```bash
source ~/.bashrc
```

### Step 3.3 — Install Node 20 and set it as default

```bash
nvm install 20
nvm use 20
nvm alias default 20
```

### Step 3.4 — Verify

```bash
node --version
```

Should print something like `v20.18.0`. If it does, Node is installed.

```bash
npm --version
```

Should print any version number. npm is the package manager that installs
your dependencies.

---

## Part 4 — Install PM2

PM2 is the process manager. It keeps your server running in the background,
restarts it if it crashes, and automatically starts it when the VPS reboots.

Without PM2: your server runs only while your SSH terminal is open.
With PM2: your server runs forever, independently.

```bash
npm install -g pm2
```

The `-g` means "install globally" — available from anywhere on the system.

Verify:

```bash
pm2 --version
```

---

## Part 5 — Install Caddy

Caddy is the reverse proxy. It does two things:
1. Receives HTTPS requests from the internet (port 443)
2. Forwards them to your Node server running locally (port 3000)

It also automatically gets and renews a free TLS certificate from Let's
Encrypt. You do nothing — it handles everything.

Port 3000 is never exposed directly to the internet. Only Caddy can reach it.

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl

curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
  | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg

curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
  | sudo tee /etc/apt/sources.list.d/caddy-stable.list

sudo apt update
sudo apt install caddy -y
```

Verify:

```bash
caddy version
```

---

## Part 6 — Deploy your middleware code

### Step 6.1 — Clone your repository from GitHub

```bash
cd ~
git clone https://github.com/YOUR_USERNAME/orbit-middleware.git
cd orbit-middleware
```

This downloads your code from GitHub onto the server.

### Step 6.2 — Install Node dependencies

```bash
npm install --production
```

This reads `package.json` and downloads the required packages (Fastify,
@libsql/client, dotenv). The `--production` flag skips development-only tools.

### Step 6.3 — Create your secrets file (.env)

The `.env` file is where your secrets live on the server. It is never in git.

```bash
cp .env.example .env
nano .env
```

`nano` is a simple text editor in the terminal. You'll see the template.
Use the arrow keys to move, and type your real values.

Fill it in like this (one database to start — add more later as needed):

```
PORT=3000
NODE_ENV=production
LOG_LEVEL=info

SUPABASE_JWT_SECRET=paste-your-supabase-jwt-secret-here

TURSO_PLATFORM_TOKEN=paste-your-turso-platform-api-token-here
TURSO_ORG=your-turso-org-slug
TURSO_GROUP=default

TURSO_URL_MAIN=libsql://your-actual-db-name.turso.io
TURSO_TOKEN_MAIN=paste-your-turso-write-token-here
```

Where to find each value:

- `SUPABASE_JWT_SECRET` → Supabase Dashboard → Project Settings → API → JWT Secret
- `TURSO_URL_MAIN` → Turso Dashboard → your DB → Connect → libsql URL
- `TURSO_TOKEN_MAIN` → Turso Dashboard → your DB → Connect → Auth Token (write-enabled)
  **This is only needed once.** After setup, the server rotates it automatically every 7 days
  and updates this file itself. You never touch it again.
- `TURSO_PLATFORM_TOKEN` → Turso Dashboard → top-right account menu → Settings → API Tokens
  → Create new token. This is your **account-level** master token used to manage databases.
  It is NOT a database token. You set it once and never change it.
- `TURSO_ORG` → your Turso organization slug. Look at the URL when logged into Turso:
  `https://app.turso.tech/YOUR-ORG-NAME` — that last part is your org slug.
- `TURSO_GROUP` → the group your databases belong to. Usually `default` unless you created
  a custom group. Check Turso Dashboard → Groups.

When done: press `Ctrl+X`, then `Y`, then `Enter` to save and exit.

> This file stays on the server only. Never copy it to your local machine or
> share it anywhere.

### Step 6.3b — Set the database name in databases.js

Open `middleware/src/databases.js` on your **local machine** and find this line:

```js
tursoDbName: 'your-actual-turso-db-name',
```

Replace `your-actual-turso-db-name` with your real Turso database name.
To find it: Turso Dashboard → your database → the name shown at the top
(also visible in the URL: the part before your org in the libsql URL,
e.g. `libsql://orbit-main-myorg.turso.io` → the database name is `orbit-main`).

> **Note:** If you already pushed your code to GitHub in Part 1 before filling
> this in, push the update now from your local machine:
> ```bash
> git add src/databases.js
> git commit -m "set turso db name"
> git push
> ```
> Then on the server run `git pull` from inside `~/orbit-middleware` before
> continuing. If you haven't cloned the repo on the server yet, don't worry —
> Step 6.1 does that and will get the latest version automatically.

### Step 6.4 — Create log directories

These are the folders where PM2 and Caddy write their log files:

```bash
sudo mkdir -p /var/log/orbit-middleware
sudo chown orbit:orbit /var/log/orbit-middleware
sudo mkdir -p /var/log/caddy
sudo chown caddy:caddy /var/log/caddy
```

---

## Part 7 — Start the server with PM2

### Step 7.1 — Start

```bash
cd ~/orbit-middleware
pm2 start ecosystem.config.js
```

This starts 2 instances of your server in cluster mode (using both CPU cores
on the CX23). PM2 manages both.

### Step 7.2 — Check it started correctly

```bash
pm2 status
```

You should see `orbit-middleware` listed **twice**, both with status `online`.
If you see `errored` — check the logs (next step) for what went wrong.

```bash
pm2 logs orbit-middleware --lines 30
```

Look for two lines like:
```
Server listening at http://127.0.0.1:3000
```

If you see `FATAL: Missing environment variables` — open `.env` and check
for typos or missing values, then run `pm2 restart orbit-middleware`.

### Step 7.3 — Test that it responds

```bash
curl http://127.0.0.1:3000/health
```

Expected response:
```json
{"status":"ok","ts":1234567890123}
```

If you get this, the server is running correctly.

### Step 7.4 — Make PM2 survive reboots

Right now PM2 would stop if the VPS restarted. Fix that:

```bash
pm2 startup
```

PM2 prints a command that looks like:
```
sudo env PATH=$PATH:/home/orbit/.nvm/versions/node/v20.x.x/bin pm2 startup ...
```

**Copy that entire command exactly as printed** and run it. It will be
different from the example above — use what PM2 actually printed.

Then save the current process list:

```bash
pm2 save
```

Now your server will start automatically every time the VPS boots.

---

## Part 8 — Configure Caddy (HTTPS)

### Step 8.1 — Edit the Caddy config

```bash
sudo nano /etc/caddy/Caddyfile
```

Delete everything in the file (hold `Ctrl+K` to delete one line at a time).

Then type or paste the contents of the `Caddyfile` from this folder.
The only change you need to make: replace `api.yourdomain.com` with your
actual subdomain.

Save: `Ctrl+X` → `Y` → `Enter`.

### Step 8.2 — Reload Caddy

```bash
sudo systemctl reload caddy
```

Check it's running:

```bash
sudo systemctl status caddy
```

Look for `active (running)` in green. Press `q` to exit.

### Step 8.3 — Test from your own computer

Open a new terminal on **your own computer** (not the server) and run:

```bash
curl https://api.yourdomain.com/health
```

Expected:
```json
{"status":"ok","ts":1234567890123}
```

If you get this — your server is live on the internet with HTTPS. ✅

**If it doesn't work immediately:** wait 60-90 seconds. Caddy needs time to
contact Let's Encrypt and get a TLS certificate on the very first run.

**If it still fails after 2 minutes:**
- Check that your DNS A record is pointing to the right IP address
- Check `sudo systemctl status caddy` for error messages
- Make sure ports 80 and 443 are open (`ufw status`)

---

## Part 9 — Wire up the Electron app

### Step 9.1 — Copy the client file into your Electron app

Take `orbitWriteClient.js` from this folder and copy it into the `electron/`
folder of your Orbit codebase.

### Step 9.2 — Set the middleware URL

Open `orbitWriteClient.js` and find this line near the top:

```js
const MIDDLEWARE_URL = 'https://api.yourdomain.com';
```

Change it to your actual subdomain.

### Step 9.3 — Wire up getSupabaseToken()

This is the most important integration step. Here is what it means:

When a user logs into Orbit via Supabase, Supabase gives the app a JWT token
— a long string that proves the user is logged in. Your Electron code stores
this somewhere after login (typically as part of the session object).

The middleware needs this token on every write request to verify the user is
real. The `getSupabaseToken()` function is where you tell the client where
to find that token.

**Ask your app agent:** "Where does the app store the Supabase access token
after login? What is the variable or object path to access it?"

The answer will look something like `session.access_token` or
`global.currentUser.token`. Once you know the path, open
`orbitWriteClient.js` and update the function:

```js
function getSupabaseToken() {
  // Replace this line with the real path your app uses:
  return global.supabaseSession?.access_token;
}
```

If this function throws or returns nothing, every request will get a 401
Unauthorized error from the middleware.

### Step 9.4 — Replace write call sites in the Electron app

Find everywhere in the Electron code that currently does a Turso write
(calls `client.execute()` or `client.batch()` for INSERT/UPDATE/DELETE).

**Before** (direct Turso write):
```js
const client = _getDpTursoClient();
try {
  await client.execute({
    sql:  `DELETE FROM devices WHERE device_id = ?`,
    args: [machineId],
  });
} finally {
  await client.close();
}
```

**After** (through middleware):
```js
const { orbitWrite } = require('./orbitWriteClient');

await orbitWrite('main', {
  sql:  `DELETE FROM devices WHERE device_id = ?`,
  args: [machineId],
});
```

**For fire-and-forget writes** (non-critical: session cleanup, schema
migrations — where you don't need to wait for confirmation):
```js
await orbitWrite('main', {
  sql:  `DELETE FROM devices WHERE device_id = ?`,
  args: [machineId],
}, { fireAndForget: true });
```

**For batch writes** (feedEngine cron sync — wherever the app currently
calls `turso.batch(queries)`):
```js
const { orbitBatch } = require('./orbitWriteClient');

// Before: await turso.batch(queries);
await orbitBatch('main', queries);
```

**READ operations (SELECT queries) stay exactly as they are.** They still
go directly from Electron to Turso. Only writes go through the middleware.

---

## Part 10 — Managing databases (now and in the future)

### Adding a new database

**Step 1 — Edit databases.js on your local machine:**

Open `middleware/src/databases.js` and add a new entry inside the
`DATABASES` object:

```js
myNewDb: {
  urlEnv:   'TURSO_URL_MYNEWDB',
  tokenEnv: 'TURSO_TOKEN_MYNEWDB',
  allowedTables: new Set(['table_one', 'table_two']),
},
```

The key (`myNewDb`) is what the Electron app will pass as the `db` field.
The `urlEnv` and `tokenEnv` values are the names of the environment variables
you'll add to `.env` on the server. They must match exactly.

**Step 2 — Push to GitHub:**

```bash
git add src/databases.js
git commit -m "add myNewDb database"
git push
```

**Step 3 — On the server, pull the update and add the secrets:**

SSH into the server, then:

```bash
cd ~/orbit-middleware
git pull
nano .env
```

Add two new lines:

```
TURSO_URL_MYNEWDB=libsql://my-new-db.turso.io
TURSO_TOKEN_MYNEWDB=the-write-token
```

Save and exit (`Ctrl+X` → `Y` → `Enter`).

**Step 4 — Reload:**

```bash
pm2 reload orbit-middleware
```

Done. The new database is live.

**Step 5 — In the Electron app:**

Just pass the new key when calling `orbitWrite`:

```js
await orbitWrite('myNewDb', { sql: `INSERT INTO table_one ...`, args: [...] });
```

### Removing a database

1. Delete its entry from `databases.js`
2. Push to GitHub
3. On the server: `git pull` → `nano .env` (delete its two lines) → `pm2 reload orbit-middleware`

### Adding a new table to an existing database

1. Open `databases.js` locally, find the db entry, add the table name string to `allowedTables`
2. Push to GitHub
3. On the server: `git pull` → `pm2 reload orbit-middleware`

No changes to `.env` needed — tables don't have their own secrets.

### Updating files manually (alternative to git)

If you prefer not to use git pull on the server, you can upload updated files
directly using an SFTP client:

1. Download **FileZilla** (free): https://filezilla-project.org
2. Open FileZilla → File → Site Manager → New Site
3. Protocol: SFTP, Host: your server IP, Port: 22
4. Logon type: Normal, User: orbit, Password: orbit user's password
5. Connect
6. Navigate to `/home/orbit/orbit-middleware/src/` on the right panel
7. Drag the updated file from your computer to that folder
8. SSH into the server and run: `pm2 reload orbit-middleware`

---

## Part 11 — Day-to-day maintenance

### Deploying code updates

Whenever you change any middleware file:

```bash
# On the server:
cd ~/orbit-middleware
git pull
npm install --production   # only needed if package.json changed
pm2 reload orbit-middleware
```

`pm2 reload` does a zero-downtime restart — it starts new instances before
stopping old ones, so no requests are dropped.

### Checking if everything is running

```bash
pm2 status                                     # are both instances online?
curl https://api.yourdomain.com/health         # does it respond over the internet?
```

### Reading logs

Logs are how you debug problems. If a write fails, the error will be here:

```bash
pm2 logs orbit-middleware           # live stream (Ctrl+C to stop)
pm2 logs orbit-middleware --lines 50  # last 50 lines
```

### After a VPS reboot

Everything restarts automatically because of `pm2 startup` and `pm2 save`.
Verify after a reboot:

```bash
pm2 status
```

Both instances should be `online` within 30 seconds of the VPS booting.

### Live resource monitor

```bash
pm2 monit
```

Shows live CPU and memory usage for each process. Press `q` to exit.

---

## Troubleshooting

| What you see | What it means | How to fix |
|-------------|---------------|-----------|
| `FATAL: Missing environment variables` in pm2 logs | `.env` is missing a value or has a typo | `nano .env`, fix the value, `pm2 restart orbit-middleware` |
| `pm2 status` shows `errored` | Server crashed at startup | `pm2 logs orbit-middleware` to see the error |
| `curl /health` → "connection refused" | PM2 is not running | `pm2 start ecosystem.config.js` |
| HTTPS not working from outside | DNS not propagated or cert not ready | Wait 2 min; check `sudo systemctl status caddy`; verify DNS A record |
| Electron gets `401 Unauthorized` | JWT token not sent or invalid | Check `getSupabaseToken()` returns a real non-null token |
| Electron gets `400 Unknown database` | Wrong db key | Key must exactly match an entry in `databases.js` |
| Electron gets `400 Table not in allowed list` | New table not registered | Add table to `allowedTables` in `databases.js`, push, `git pull` + `pm2 reload` on server |
| Electron gets `500` with a detail message | Turso rejected the write | `pm2 logs` — the `detail` field shows the exact Turso error |
| pm2 logs shows `token rotation failed` | Turso Platform API call failed | Check `TURSO_PLATFORM_TOKEN`, `TURSO_ORG`, `TURSO_GROUP` in `.env`. The old token keeps working for up to 10 days while you fix it. |
| pm2 logs shows `Automatic token rotation is DISABLED` | Platform token vars missing from `.env` | Add `TURSO_PLATFORM_TOKEN`, `TURSO_ORG`, `TURSO_GROUP` to `.env`, then `pm2 restart orbit-middleware` |

---

## Token rotation — how it works

This is automatic. You do not need to do anything after initial setup.

Every 7 days, for each configured database, the server:

1. Calls Turso's Platform API to create a **new** write token (with a 10-day expiry)
2. Swaps the live database client to use the new token **in memory** — immediately,
   without stopping the server or dropping any requests
3. Writes the new token to `.env` on disk so it survives a server restart
4. Tells Turso to invalidate all old tokens for the database group

The new token is created and put into use **before** the old ones are invalidated,
so there is never a moment where the server has no valid token.

If rotation fails for any reason (e.g. a network blip when contacting Turso's API),
the server logs the error and keeps using the existing token. The old token was
created with a 10-day expiry, and rotation runs every 7 days — so there are always
3 days of overlap where the old token is still valid. The next rotation attempt
will succeed and everything continues normally.

The only token you manage manually is `TURSO_PLATFORM_TOKEN` — your Turso account
API token. This is a long-lived management key, not a database write token. You
set it once and forget it.

---

## Security summary

- **Turso write tokens** live only in `/home/orbit/orbit-middleware/.env` on
  the server. Never in the Electron app. Never in git.
- **Write tokens rotate automatically every 7 days** — the server creates a new
  token, swaps to it without any downtime, and invalidates the old one. You never
  touch them after initial setup.
- **Every request is authenticated** using the user's own Supabase JWT — the
  same token the app already has from login. No extra secrets in the app.
- **All SQL is validated** before reaching Turso — only INSERT, UPDATE, DELETE,
  and CREATE TABLE IF NOT EXISTS on explicitly listed tables are allowed through.
- **Port 3000 is not internet-facing** — Caddy proxies it, only ports 80/443
  are reachable from outside.
- **HTTPS is automatic** — Caddy + Let's Encrypt handles certificates for free,
  with automatic renewal.

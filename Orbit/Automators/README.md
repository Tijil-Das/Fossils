# Automators Module

This directory contains standalone automation scripts and tools to manage infrastructure configurations.

---

## 🔑 Google Drive & D1 Token Authenticator
File: [gdrive-d1-authenticator.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/Automators/gdrive-d1-authenticator.cjs)

This script is a standalone Node.js CLI utility designed to authenticate Google Drive publisher accounts and securely upload/sync their access and refresh tokens directly to your Cloudflare D1 SQL database.

### ⚙️ Initial Configuration
Before running the authenticator script, open [gdrive-d1-authenticator.cjs](file:///c:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/Automators/gdrive-d1-authenticator.cjs) and edit the credentials configuration block at the top of the file:

```javascript
// =========================================================================
// CONFIGURATION (Replace the placeholders below with your actual credentials)
// =========================================================================
const GOOGLE_CLIENT_ID = 'YOUR_GOOGLE_CLIENT_ID';
const GOOGLE_CLIENT_SECRET = 'YOUR_GOOGLE_CLIENT_SECRET';

const CF_ACCOUNT_ID = 'YOUR_CLOUDFLARE_ACCOUNT_ID';
const CF_D1_DATABASE_ID = 'YOUR_CF_D1_DATABASE_ID';
const CF_API_TOKEN = 'YOUR_CLOUDFLARE_API_TOKEN';
// =========================================================================
```

### 🚀 Running the Script
Open your terminal in the project root directory and execute:
```powershell
node Automators/gdrive-d1-authenticator.cjs
```

1. **Enter Google Account Index:** Input the index of the account you want to authenticate (e.g., `1` to `5`).
2. **Authorize via Browser:** The script automatically opens your default system browser and requests authorization to manage Google Drive files for this application.
3. **Automatic D1 Sync:** Upon authorization, the script exchanges the callback code for access/refresh tokens and pushes them to your Cloudflare D1 database using a SQL `UPDATE` query (preserving existing fields, like `folder_id`).

### 🧪 Testing the Worker
To manually trigger and test the Cloudflare worker that refreshes these tokens, use the following command:
```powershell
curl https://<name of worker>/trigger-refresh
```

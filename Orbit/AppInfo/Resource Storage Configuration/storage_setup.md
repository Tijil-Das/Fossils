# Storage Provider Configuration Guide

This document explains how the Orbit app is configured to choose between **Google Drive** and **Cloudflare R2 Object Storage** for resource storage.

---

## 📂 Configuration Location
All storage provider settings are centralized in:
- [storage.js](file:///C:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/src/config/storage.js)

---

## 🛠️ How to Configure

Developers can configure the active storage provider using one of two methods:

### Method A: Interactive Wizard (Recommended)
Run the built-in configuration wizard in your terminal:
```bash
npm run config-storage
```
This wizard will prompt you:
1. Select the active storage provider (Google Drive or Cloudflare R2).
2. Enter the number of Google accounts (if Google Drive is selected).

It will then automatically generate and update [storage.js](file:///C:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/src/config/storage.js).

### Method B: Manual Configuration
Open [storage.js](file:///C:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/src/config/storage.js) and update the exports directly:

1. **Active Storage Provider**:
   Change `ACTIVE_RESOURCE_STORAGE` to either:
   - `STORAGE_PROVIDERS.GOOGLE_DRIVE`
   - `STORAGE_PROVIDERS.CLOUDFLARE_R2`
   - `STORAGE_PROVIDERS.PARTIAL_R2`

2. **Google Drive Account Count**:
   If `ACTIVE_RESOURCE_STORAGE` is Google Drive, set `GOOGLE_DRIVE_ACCOUNT_COUNT` to a positive integer (representing the number of Google accounts configured for resource storage).

---

## 🔌 Integration (Consuming the Configuration)

Other modules and components within the app can import these settings to adjust their behavior dynamically.

### Example Usage:

```javascript
import { 
  ACTIVE_RESOURCE_STORAGE, 
  isGoogleDrive, 
  isCloudflareR2, 
  isPartialR2,
  GOOGLE_DRIVE_ACCOUNT_COUNT 
} from '../config/storage.js';

// Example check:
if (isGoogleDrive) {
  console.log(`Using Google Drive with ${GOOGLE_DRIVE_ACCOUNT_COUNT} account(s).`);
  // Initialize Google Drive client/service...
} else if (isCloudflareR2) {
  console.log("Using Cloudflare R2 Object Storage.");
  // Initialize Cloudflare R2 client/service...
} else if (isPartialR2) {
  console.log("Using Partial Cloudflare R2 Storage.");
  // Initialize Partial R2 client/service...
}
```

---

## ⚠️ Internal Validations
The configuration file includes checks to prevent invalid configurations. For example, if Google Drive is active, it validates that `GOOGLE_DRIVE_ACCOUNT_COUNT` is a positive integer. If validation fails, an error is thrown, preventing the app from running in an invalid state.

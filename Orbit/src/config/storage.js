/**
 * ============================================================================
 *                    ORBIT DEV-ONLY STORAGE CONFIGURATION
 * ============================================================================
 * 
 * This is the central configuration file to tell whether the resources are
 * stored in Google Drive or Cloudflare R2.
 * 
 * ────────────────────────────────────────────────────────────────────────────
 * ⚙️  HOW TO CONFIGURE:
 * ────────────────────────────────────────────────────────────────────────────
 * 
 * OPTION A: Interactive CLI (Recommended)
 *   Run the following command in your terminal to set this up interactively:
 *   👉 npm run config-storage
 * 
 * OPTION B: Manual Editing
 *   1. Set ACTIVE_RESOURCE_STORAGE to either:
 *      - STORAGE_PROVIDERS.GOOGLE_DRIVE
 *      - STORAGE_PROVIDERS.CLOUDFLARE_R2
 *      - STORAGE_PROVIDERS.PARTIAL_R2
 * 
 *   2. If using GOOGLE_DRIVE, set GOOGLE_DRIVE_ACCOUNT_COUNT to a positive
 *      integer representing the number of Google accounts.
 * 
 * ============================================================================
 */

// Define the available storage provider options
export const STORAGE_PROVIDERS = {
  GOOGLE_DRIVE: 'google_drive',
  CLOUDFLARE_R2: 'cloudflare_r2',
  PARTIAL_R2: 'partial_r2',
};

// ----------------------------------------------------------------------------
// 1. CHOOSE ACTIVE PROVIDER
// ----------------------------------------------------------------------------
export const ACTIVE_RESOURCE_STORAGE = STORAGE_PROVIDERS.PARTIAL_R2;

// ----------------------------------------------------------------------------
// 2. CONFIGURE PROVIDER-SPECIFIC SETTINGS
// ----------------------------------------------------------------------------
// If Google Drive mode is active, specify the number of Google accounts to use (must be a positive integer).
export const GOOGLE_DRIVE_ACCOUNT_COUNT = null;

// ----------------------------------------------------------------------------
// 3. EXPORTS & INTERNAL VALIDATIONS (Do not edit below this line)
// ----------------------------------------------------------------------------

export const isGoogleDrive = ACTIVE_RESOURCE_STORAGE === STORAGE_PROVIDERS.GOOGLE_DRIVE;
export const isCloudflareR2 = ACTIVE_RESOURCE_STORAGE === STORAGE_PROVIDERS.CLOUDFLARE_R2;
export const isPartialR2 = ACTIVE_RESOURCE_STORAGE === STORAGE_PROVIDERS.PARTIAL_R2;

if (isGoogleDrive) {
  if (typeof GOOGLE_DRIVE_ACCOUNT_COUNT !== 'number' || !Number.isInteger(GOOGLE_DRIVE_ACCOUNT_COUNT) || GOOGLE_DRIVE_ACCOUNT_COUNT < 1) {
    throw new Error(
      "Configuration Error: When ACTIVE_RESOURCE_STORAGE is Google Drive, GOOGLE_DRIVE_ACCOUNT_COUNT must be a positive integer."
    );
  }
}

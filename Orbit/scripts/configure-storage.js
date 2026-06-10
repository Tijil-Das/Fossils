import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CONFIG_PATH = path.resolve(__dirname, '../src/config/storage.js');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function askQuestion(query) {
  return new Promise((resolve) => rl.question(query, resolve));
}

async function main() {
  console.log('\x1b[36m%s\x1b[0m', '\n======================================================');
  console.log('\x1b[36m%s\x1b[0m', '      Orbit Storage Configuration Wizard (Dev Only)   ');
  console.log('\x1b[36m%s\x1b[0m', '======================================================\n');

  console.log('Select the active resource storage provider:');
  console.log('  \x1b[33m[1]\x1b[0m Google Drive');
  console.log('  \x1b[33m[2]\x1b[0m Cloudflare R2 Object Storage');
  console.log('  \x1b[33m[3]\x1b[0m Partial R2\n');

  let provider = '';
  while (true) {
    const choice = await askQuestion('Select option (1, 2, or 3): ');
    if (choice.trim() === '1') {
      provider = 'GOOGLE_DRIVE';
      break;
    } else if (choice.trim() === '2') {
      provider = 'CLOUDFLARE_R2';
      break;
    } else if (choice.trim() === '3') {
      provider = 'PARTIAL_R2';
      break;
    } else {
      console.log('\x1b[31m%s\x1b[0m', 'Invalid choice. Please enter 1, 2, or 3.');
    }
  }

  let accountCount = 1;
  if (provider === 'GOOGLE_DRIVE') {
    while (true) {
      const countInput = await askQuestion('\nEnter the number of Google accounts to use (integer, minimum 1): ');
      const parsed = parseInt(countInput.trim(), 10);
      if (!isNaN(parsed) && Number.isInteger(parsed) && parsed >= 1) {
        accountCount = parsed;
        break;
      } else {
        console.log('\x1b[31m%s\x1b[0m', 'Invalid input. Please enter a positive integer (e.g. 1, 2, 3).');
      }
    }
  }

  // Generate storage.js content
  const content = `/**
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
export const ACTIVE_RESOURCE_STORAGE = STORAGE_PROVIDERS.${provider};

// ----------------------------------------------------------------------------
// 2. CONFIGURE PROVIDER-SPECIFIC SETTINGS
// ----------------------------------------------------------------------------
// If Google Drive mode is active, specify the number of Google accounts to use (must be a positive integer).
export const GOOGLE_DRIVE_ACCOUNT_COUNT = ${provider === 'GOOGLE_DRIVE' ? accountCount : 'null'};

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
`;

  try {
    fs.writeFileSync(CONFIG_PATH, content, 'utf8');
    console.log('\x1b[32m%s\x1b[0m', `\n✔ Successfully updated configuration at ${CONFIG_PATH}`);
    console.log(`  Active Storage: ${provider}`);
    if (provider === 'GOOGLE_DRIVE') {
      console.log(`  Google Accounts: ${accountCount}`);
    }
  } catch (error) {
    console.error('\x1b[31m%s\x1b[0m', '\n✖ Failed to write configuration file:', error.message);
  }

  rl.close();
}

main().catch((err) => {
  console.error(err);
  rl.close();
});

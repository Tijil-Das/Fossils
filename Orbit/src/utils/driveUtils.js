/**
 * Reconstructs a Google Drive view URL from a file ID.
 * @param {string} driveId
 * @returns {string}
 */
export function getDriveUrl(driveId) {
  if (!driveId) return null;
  return `https://drive.google.com/file/d/${driveId}/view`;
}

/**
 * Returns an internal orbit-stream:// URL for a Drive file ID.
 * This is handled by the custom protocol registered in main.cjs and
 * streams bytes directly through the authenticated Drive API — no browser redirects.
 * @param {string} driveId
 * @returns {string|null}
 */
export function getOrbitStreamUrl(driveId) {
  if (!driveId) return null;
  return `orbit-stream://${driveId}`;
}

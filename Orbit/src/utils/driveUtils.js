/**
 * Reconstructs a Google Drive view URL from a file ID.
 * @param {string} driveId
 * @returns {string}
 */
export function getDriveUrl(driveId) {
  if (!driveId) return null;
  return `https://drive.google.com/file/d/${driveId}/view`;
}

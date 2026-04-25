/**
 * UserFinderService
 * 
 * Secure IPC proxy routing frontend queries to the Turso-bound main process.
 */
export class UserFinderService {
  /**
   * Initializes the directory fetch of the top 50 available profiles
   */
  static async browse() {
    if (!window.electron || !window.electron.userFinder) {
      console.warn("Electron IPC Bridge missing. Operating in degraded fallback mode.");
      return [];
    }
    return await window.electron.userFinder.browse();
  }

  /**
   * Executes the Smart Search Regex-bound engine securely on the main node process.
   * Can optionally override the regex with a manual mode.
   */
  static async search(input: string, mode: string | null = null) {
    if (!window.electron || !window.electron.userFinder) {
      return [];
    }
    return await window.electron.userFinder.search({ query: input, mode });
  }
}

/**
 * PublisherFinderService
 * 
 * Frontend interface that securely queries Turso via Electron Main Process IPC.
 * This ensures the Turso database tokens remain secure and are not compiled into the Vite frontend payload.
 */
export class PublisherFinderService {
  /**
   * Initializes the directory fetch of the top 50 available profiles
   */
  static async browse() {
    if (!window.electron || !window.electron.publisherFinder) {
      console.warn("Electron IPC Bridge missing. Operating in degraded fallback mode.");
      return [];
    }
    return await window.electron.publisherFinder.browse();
  }

  /**
   * Executes the Smart Search Regex-bound engine securely on the main node process.
   */
  static async search(input: string) {
    if (!window.electron || !window.electron.publisherFinder) {
      return [];
    }
    return await window.electron.publisherFinder.search(input);
  }
}

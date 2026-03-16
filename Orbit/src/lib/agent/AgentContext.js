/**
 * AgentContextSerializer
 *
 * This singleton is the "eyes" of the AI.
 * React components register their current semantic state here.
 * When the Main Process AI asks "What am I looking at?", this class
 * bundles the registry into a clean JSON object and returns it instantly.
 */

class AgentContextSerializerClass {
  constructor() {
    this.contextLayers = {
      app: {
        currentView: "dashboard",
        theme: "light",
      },
      // Feature components override these layers when they mount/update.
      // e.g., notebook: { id: 123, blocks: [...] }
    };
  }

  /**
   * Called by a React component to announce its state to the AI.
   * Example: NoteEditor.jsx calls `AgentContext.set("notebook", { id: note.id, title: note.title })`
   */
  set(layerName, data) {
    this.contextLayers[layerName] = data;
    console.log(`[AgentContext] Updated layer: ${layerName}`);
  }

  /**
   * Called by a React component to remove its state when it unmounts.
   */
  clear(layerName) {
    delete this.contextLayers[layerName];
  }

  /**
   * Called by the IPC listener when the Main Process asks for the context.
   * Compiles all active layers into a single JSON snapshot.
   */
  getSnapshot() {
    // Return a deeply cloned snapshot to prevent reference mutations
    return JSON.parse(JSON.stringify(this.contextLayers));
  }
}

export const AgentContext = new AgentContextSerializerClass();

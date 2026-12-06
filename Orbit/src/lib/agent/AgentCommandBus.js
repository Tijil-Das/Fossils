/**
 * AgentCommandBus
 *
 * This singleton bus sits between the Electron Main Process Agent and the React UI.
 * It is responsible for:
 * 1. Receiving structured Redux-style commands `{ type: "NAVIGATE", payload: { ... } }` from IPC.
 * 2. Emitting an event that a React component (like `App.jsx`) is listening to.
 * 3. Returning a Promise back to the IPC `invoke` handler.
 * 4. Waiting until the React component finishes rendering the new state and calls `resolveCurrentCommand()`.
 * 5. Resolving the Promise, letting the Main Process Agent proceed.
 */

class AgentCommandBusClass {
  constructor() {
    this.listeners = new Set();
    
    // Holds the Promise `resolve` and `reject` functions for the currently executing command.
    this.pendingCommand = null;
    
    // The structured UI payload of what to do (e.g. { type: 'NAVIGATE', payload: { view: 'settings' } })
    this.currentCommandData = null;
  }

  /**
   * Called by the global IPC listener in React when the Main process says "Do this".
   * 
   * @param {object} command - { type, payload }
   * @returns {Promise<any>} - Resolves only when the UI finishes rendering.
   */
  async dispatch(command) {
    if (this.pendingCommand) {
      // The Agent sent a command while another was still resolving.
      // We reject the old one to keep the UI from locking up.
      console.warn(`[AgentBus] Aborting previous pending command to process new one.`);
      this.rejectCurrentCommand(new Error("Command preempted by a newer command."));
    }

    console.log(`[AgentBus] Intercepted Agent Command:`, command);
    this.currentCommandData = command;

    return new Promise((resolve, reject) => {
      this.pendingCommand = { resolve, reject };

      // Broadcast to any React components that are listening
      // E.g., App.jsx is listening for NAVIGATE. NoteEditor is listening for WRITE_TEXT.
      let handled = false;
      for (let listener of this.listeners) {
        // If the listener returns true, it claims responsibility for resolving the Promise
        // when its render cycle finishes.
        if (listener(command)) {
          handled = true;
          break; // Stop propagating; the command was claimed.
        }
      }

      if (!handled) {
        // If no component claimed the event, we resolve immediately so the Agent doesn't hang.
        console.warn(`[AgentBus] Command ${command.type} had no listeners. Resolving immediately.`);
        this.resolveCurrentCommand({ warning: "No UI component handled this command." });
      }
    });
  }

  /**
   * React components call this inside a `useEffect` once they have confirmed
   * the state change requested by the Agent has successfully re-rendered the DOM.
   * 
   * @param {any} resultData - The data to pass back to the LLM (e.g. "Note successfully opened")
   */
  resolveCurrentCommand(resultData = "Success") {
    if (this.pendingCommand) {
        console.log(`[AgentBus] React component finished resolving command. Telling Main Process to proceed.`);
        this.pendingCommand.resolve({ success: true, data: resultData });
        this.cleanup();
    }
  }

  rejectCurrentCommand(error) {
    if (this.pendingCommand) {
        this.pendingCommand.resolve({ success: false, error: error.message || error });
        this.cleanup();
    }
  }

  cleanup() {
    this.pendingCommand = null;
    this.currentCommandData = null;
  }

  /**
   * Register a React component to listen for Command Bus events.
   * Listeners should return `true` if they handle the specific command `type`, `false` otherwise.
   */
  subscribe(callback) {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }
}

// Export a singleton instance.
export const AgentCommandBus = new AgentCommandBusClass();

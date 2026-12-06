/* eslint-env node */
const { ipcMain } = require('electron');
const { AGENT_RENDERER_REPLY_TIMEOUT_MS } = require('../values.cjs');

/**
 * Executes an agent tool via the React renderer's window.__orbit API
 * or direct IPC, depending on the tool.
 *
 * @param {BrowserWindow} mainWindow
 * @param {string}        toolName
 * @param {object}        args
 * @returns {Promise<string>} JSON string result
 */
async function executeAgentAction(mainWindow, toolName, args) {
  if (!mainWindow || !mainWindow.webContents) {
    throw new Error('Main window is not available to execute the agent action.');
  }

  console.log(`[AgentAction] Executing: ${toolName} with args:`, args);

  try {
    let result;

    switch (toolName) {

      // ── General-Purpose JavaScript Execution ─────────────────────────────
      // The agent calls this with JS code that calls window.__orbit.* methods.
      case 'run_js': {
        const code = String(args.code || '');
        // Wrap in async IIFE so the agent can use await; also catch errors.
        const wrapped = `
          (async () => {
            try {
              const __result = await (async () => { ${code} })();
              return { success: true, result: __result };
            } catch (e) {
              return { success: false, error: e.message };
            }
          })()
        `;
        const execResult = await mainWindow.webContents.executeJavaScript(wrapped, true);
        if (execResult && execResult.success === false) {
          throw new Error(execResult.error || 'JavaScript execution failed');
        }
        result = execResult?.result;
        break;
      }

      // ── Dedicated Note Window Execution ────────────────────────────────────
      case 'run_note_js': {
        const code = String(args.code || '');
        const wrapped = `
          (async () => {
            try {
              if (typeof window.__orbit === 'undefined' || typeof window.__orbit.executeNoteCommand === 'undefined') {
                 throw new Error("Orbit API not loaded in main window.");
              }
              return await window.__orbit.executeNoteCommand(${JSON.stringify(code)});
            } catch (e) {
              return { success: false, error: e.message };
            }
          })()
        `;
        const execResult = await mainWindow.webContents.executeJavaScript(wrapped, true);
        if (execResult && execResult.success === false) {
           throw new Error(execResult.error);
        }
        if (execResult && execResult.result && execResult.result.success === false) {
           throw new Error("Note Error: " + execResult.result.error);
        }
        result = execResult?.result?.result !== undefined ? execResult.result.result : "Done.";
        break;
      }

      // ── Context (kept for backwards compat / simplicity) ──────────────────
      case 'read_current_context':
        result = await sendToRendererWithReply(mainWindow, 'agent:get-context', null, 'agent:get-context-reply');
        break;

      default:
        throw new Error(`Unknown agent tool: ${toolName}. Use run_js to call window.__orbit.* instead.`);
    }

    console.log(`[AgentAction] Result for ${toolName}:`, result);
    return JSON.stringify({ success: true, result });

  } catch (error) {
    console.error(`[AgentAction] Error executing ${toolName}:`, error);
    return JSON.stringify({ success: false, error: error.message });
  }
}

/**
 * Helper to send a message to the React Renderer and await a specific reply event.
 */
function sendToRendererWithReply(mainWindow, sendEvent, payload, replyEvent) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      ipcMain.removeAllListeners(replyEvent);
      reject(new Error(`Timeout waiting for React to reply to ${sendEvent}`));
    }, AGENT_RENDERER_REPLY_TIMEOUT_MS);

    ipcMain.once(replyEvent, (_event, response) => {
      clearTimeout(timeout);
      if (response && response.success === false) {
        reject(new Error(response.error || 'Renderer declined the command.'));
      } else {
        resolve(response ? response.data : response);
      }
    });

    mainWindow.webContents.send(sendEvent, payload);
  });
}

module.exports = { executeAgentAction };

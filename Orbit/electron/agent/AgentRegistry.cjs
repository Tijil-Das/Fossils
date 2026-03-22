/* eslint-env node */
const ToolRegistry = {};

function registerTool(name, schema) {
  ToolRegistry[name] = schema;
}

function getAvailableTools() {
  return Object.values(ToolRegistry);
}

function getToolSchema(name) {
  return ToolRegistry[name];
}

// ── General-Purpose JS Execution ─────────────────────────────────────────────
// The agent uses this to call any window.__orbit.* function in the renderer.

registerTool('run_js', {
  type: 'function',
  function: {
    name: 'run_js',
    description:
      'Execute JavaScript in the Orbit renderer process. ' +
      'Use window.__orbit.* methods to control the app. ' +
      'The code runs in an async context — you can use await. ' +
      'Return a value by using "return <value>" at the end of the code. ' +
      'Available API: window.__orbit.navigate(view), ' +
      'window.__orbit.getContext(), ' +
      'window.__orbit.getNotebooks(), window.__orbit.createNotebook(name), ' +
      'window.__orbit.getChapters(notebookId), window.__orbit.createChapter(notebookId, name), ' +
      'window.__orbit.getNotes(notebookId, chapterId), window.__orbit.createNote(notebookId, chapterId, title, type), ' +
      'window.__orbit.openNote(noteId, chapterId, notebookId, title, type), ' +
      'window.__orbit.searchNotes(query), ' +
      'window.__orbit.getMusicLibrary(), window.__orbit.playMusic(query), ' +
      'window.__orbit.pauseMusic(), window.__orbit.stopMusic(), ' +
      'window.__orbit.ipcInvoke(channel, ...args), ' +
      'window.__orbit.writeToBasicNote(notebookId, chapterId, noteId, text, replace=false), ' +
      'window.__orbit.executeNoteCommand(\'(async () => { /* code using window.__noteAgentAPI.* */ })()\').',
    parameters: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description:
            'JavaScript code to execute. Must use window.__orbit.* methods. ' +
            'Example: "return window.__orbit.createNotebook(\'My Notes\')" ' +
            'Example: "return window.__orbit.playMusic(\'Rain\')" ' +
            'Example: "const nbs = window.__orbit.getNotebooks(); window.__orbit.navigate(\'notebook\'); return nbs;" ' +
            'Example: "return window.__orbit.executeNoteCommand(\'return window.__noteAgentAPI.drawShape({ type: \\\'triangle\\\', x: 100, y: 100, width: 200, height: 200, fill: \\\'#ff0000\\\' })\');"',
        },
      },
      required: ['code'],
    },
  },
});

// ── Note-Specific JS Execution ───────────────────────────────────────────────
// Dedicated tool to execute code inside an Advanced Note Window without double-escaping.

registerTool('run_note_js', {
  type: 'function',
  function: {
    name: 'run_note_js',
    description:
      'Execute JavaScript securely inside the active Advanced Note window. ' +
      'Use this INSTEAD of run_js + executeNoteCommand when you are manipulating the canvas. ' +
      'Available API: window.__noteAgentAPI.* ' +
      'Methods: addPage(), insertPage(idx), deletePage(idx), writeNativeText({text, append?}), writeText({text, x, y...}) (floating), ' +
      'drawShape({type, x, y, ...}), drawPath({points, ...}), updateObject(id, upd), ' +
      'deleteObject(id), setPageBackground(idx, opts). ' +
      'CRITICAL: DO NOT write massive scripts exceeding 50 lines in a single call! Break large note creations (like an essay with many drawings) into MULTIPLE sequential or parallel `run_note_js` calls to avoid JSON grammar crashes.',
    parameters: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description:
            'JavaScript code to execute in the note window. Keep it SHORT (under 50 lines per call). ' +
            'Example: "window.__noteAgentAPI.drawShape({ type: \\\'rect\\\', x: 50, y: 50, width: 100, height: 100, fill: \\\'yellow\\\' });"'
        },
      },
      required: ['code'],
    },
  },
});

// ── Context Reader ────────────────────────────────────────────────────────────

registerTool('read_current_context', {
  type: 'function',
  function: {
    name: 'read_current_context',
    description:
      'Read the current app state (which view/section the user sees, notebook navigation, etc.). ' +
      'Use this before performing actions when you need to know the current state.',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
});

module.exports = {
  ToolRegistry,
  registerTool,
  getAvailableTools,
  getToolSchema,
};

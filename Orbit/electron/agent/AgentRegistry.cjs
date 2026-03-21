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
      'window.__orbit.writeToBasicNote(notebookId, chapterId, noteId, text, replace=false).',
    parameters: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description:
            'JavaScript code to execute. Must use window.__orbit.* methods. ' +
            'Example: "return window.__orbit.createNotebook(\'My Notes\')" ' +
            'Example: "return window.__orbit.playMusic(\'Rain\')" ' +
            'Example: "const nbs = window.__orbit.getNotebooks(); window.__orbit.navigate(\'notebook\'); return nbs;"',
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

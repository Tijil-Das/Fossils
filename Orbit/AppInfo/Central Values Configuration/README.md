# Central Values & Constants Configuration Guide

This document describes the structure of Orbit's central constant system and how to use the interactive CLI configurer and codebase scanner.

---

## 📂 Architecture overview

Orbit utilizes two global values files to manage performance settings, timeout limits, thresholds, and magic constants:

1. **Backend values**: [values.cjs](file:///C:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/values.cjs) (CommonJS module for the Electron main process)
2. **Frontend values**: [values.js](file:///C:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/src/utils/values.js) (ES module for React components, hooks, and renderer helpers)

Many constants are *shared* between the backend and frontend (e.g. `USER_DP_MAX_SIZE`, `AVATAR_FONT_RATIO`, `SYNC_MAX_RETRIES`). Keeping them manually synced can lead to errors.

---

## 🛠️ The Interactive Wizard & Scanner

To simplify global value management, an advanced configuration tool is provided:

```bash
npm run config-values
```

This wizard opens an interactive command menu with three main functions:

### 1. Search & Edit Existing Constants (Search-As-You-Type)
- **Real-time Filtering**: Search query updates matching results and filters them interactively as you type.
- **Value Previews**: Instantly shows the current active values of all matching constants right in the results grid.
- **Smart Context Descriptions**: Shows the full multiline description and notes for **only the specific parameter** currently highlighted by your selection cursor.
- **Interactive Highlight**: Navigate the list using the **UP/DOWN arrow keys**. Press **Enter** on the highlighted item to view/edit.
- **Interactive Mutation**: The wizard modifies `values.cjs` and **automatically propagates** changes to the frontend mirror `values.js` if shared.

### 2. Scan Codebase for Hardcoded Magic Values
- Scans `src/` and `electron/` source directories.
- Identifies potential hardcoded literals such as timeout delays, numeric literals (e.g. threshold boundaries), port numbers, local storage keys, and raw URL/endpoints.
- Prompts you to select a suspected hardcoded value and **extract** it into the central config files.
- **Auto-refactoring**: If chosen, the tool automatically replaces the hardcoded value in the source file, calculates the relative path, and injects/updates the appropriate import/require block (e.g. adding it to the destructured `const { ... } = require('./values.cjs')` list).

### 3. Add a New Constant to Config
- Registers a new constant name, value, description, and shared flag.
- Appends the constant definition to the end of the files and registers it in `module.exports`.

### 4. List All Constants & Values (Scrollable Browser)
- Opens a dedicated scrollable list view containing **all 84+ global constants**.
- Use the **UP/DOWN arrow keys** to navigate and scroll through the entire list cleanly.
- Displays description, comments, and notes for the currently highlighted constant in real-time.
- Press **Enter** on any constant to display detailed metadata and open the editor flow.

---

## ⚠️ Guidelines for Developers

- **Never Hardcode**: Always use `npm run config-values` to extract hardcoded configuration literals.
- **Naming Conventions**: Constant names must be in `UPPERCASE_ONLY` with underscores (e.g., `OLLAMA_GPU_RELEASE_DELAY_MS`).
- **Sync Safety**: When adding constants manually, prefer using option 3 in the CLI wizard to ensure exports and mirror alignments are generated correctly.

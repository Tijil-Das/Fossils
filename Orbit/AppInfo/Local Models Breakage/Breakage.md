# Local Models Breakage and Deactivation Documentation

This document records the design decisions and steps taken to disable and hide the local models engine (Ollama) from the Orbit application to prevent breakage.

## Reason for Deactivation
Integrating and launching local models automatically on runtime has been disabled to prevent breakages, resource contentions, execution delays, and compatibility issues. Disabling background checks guarantees a smooth and stable execution profile restricted to reliable cloud API services.

## Isolation Details

### 1. Hook Stubbing (`src/hooks/useOllamaSetup.js`)
The React hook responsible for checking Ollama installation, initializing the engine, starting the daemon process, and checking model directories has been completely disabled. It now immediately returns a `'disabled'` state and contains no background `useEffect` triggers.

### 2. Main Process IPC Interception (`electron/main.cjs`)
All `ollama:*` IPC handlers in Electron's main process have been replaced with stubs returning mock, safe values (e.g., `isInstalled: false`, `isRunning: false`, empty model list). This ensures that even if a renderer process attempts direct IPC communication:
- No child processes (`spawn`, `exec`) are created.
- No local executables are executed.
- No network requests are made to `localhost:11434`.

### 3. UI Deactivation (`src/components/Settings.jsx` & `src/components/GeminiChat.jsx`)
- The Local Models configuration options and toggle buttons have been removed from the Settings panel.
- Local models are removed from the active model selection list in the chat.

const { exec, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const LOCAL_OLLAMA_EXE = path.join(os.homedir(), '.ollama', 'bin', 'ollama.exe');

/**
 * Returns the absolute path to the ollama executable.
 * Checks local install first (our custom install location), then falls back to PATH.
 * Returns null if not found anywhere.
 */
function getOllamaExePath() {
  if (fs.existsSync(LOCAL_OLLAMA_EXE)) return LOCAL_OLLAMA_EXE;
  // Try to find via PATH using 'where' on Windows
  return 'ollama'; // Fallback — spawn will throw ENOENT if not in PATH, which we catch
}

function checkOllamaInstalled() {
  return new Promise((resolve) => {
    // Fast path: check local install location first
    if (fs.existsSync(LOCAL_OLLAMA_EXE)) return resolve(true);

    // Fallback: check PATH
    exec('ollama --version', (error) => {
      resolve(!error);
    });
  });
}

async function checkOllamaRunning() {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2000);
    const response = await fetch('http://localhost:11434', { signal: controller.signal });
    clearTimeout(timeout);
    return response.ok;
  } catch (error) {
    return false;
  }
}

function startOllamaServe() {
  try {
    const exePath = getOllamaExePath();
    const child = spawn(exePath, ['serve'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    // Swallow ENOENT and other spawn errors silently — 
    // we don't want an unhandled exception crashing the app
    child.on('error', (err) => {
      console.warn('[Ollama] Failed to start ollama serve:', err.message);
    });
    child.unref();
  } catch (err) {
    console.warn('[Ollama] startOllamaServe threw:', err.message);
  }
}

async function getInstalledModels() {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const response = await fetch('http://localhost:11434/api/tags', { signal: controller.signal });
    clearTimeout(timeout);
    
    if (!response.ok) {
      return [];
    }
    
    const data = await response.json();
    return data.models || [];
  } catch (error) {
    return [];
  }
}

async function pullModel(modelName, onProgress) {
  try {
    const response = await fetch('http://localhost:11434/api/pull', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: modelName, stream: true })
    });
    
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop(); // Keep incomplete line
      
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const data = JSON.parse(line);
          const percent = (data.total && data.completed) 
            ? (data.completed / data.total) * 100 
            : null;
          onProgress({ status: data.status, percent });
        } catch (e) {}
      }
    }
  } catch (error) {
    console.error('Error pulling model:', error);
    onProgress({ status: 'Error', percent: null });
  }
}

async function chatStream(modelName, messages, onToken, onDone, onError) {
  try {
    const response = await fetch('http://localhost:11434/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: modelName, messages, stream: true })
    });

    if (!response.ok) {
      const text = await response.text();
      return onError(`HTTP error ${response.status}: ${text}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop(); // Keep incomplete line

      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const data = JSON.parse(line);
          if (data.message && data.message.content) {
            onToken(data.message.content);
          }
          if (data.done) {
            onDone();
          }
        } catch (e) {}
      }
    }
  } catch (error) {
    onError(error.message);
  }
}

module.exports = {
  checkOllamaInstalled,
  checkOllamaRunning,
  startOllamaServe,
  getInstalledModels,
  pullModel,
  chatStream
};

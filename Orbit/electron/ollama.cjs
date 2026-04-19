const { exec, spawn } = require('child_process');

function checkOllamaInstalled() {
  return new Promise((resolve) => {
    // 1. Check if simple PATH command works
    exec('ollama --version', (error) => {
      if (!error) {
        return resolve(true);
      }
      
      // 2. Check explicitly locally
      const fs = require('fs');
      const path = require('path');
      const os = require('os');
      const localExe = path.join(os.homedir(), '.ollama', 'bin', 'ollama.exe');
      resolve(fs.existsSync(localExe));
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
  const child = spawn('ollama', ['serve'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  });
  child.unref();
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

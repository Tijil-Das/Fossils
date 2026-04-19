const { exec, spawn } = require('child_process');

function checkOllamaInstalled() {
  return new Promise((resolve) => {
    exec('ollama --version', (error) => {
      if (error) {
        resolve(false);
      } else {
        resolve(true);
      }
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

module.exports = {
  checkOllamaInstalled,
  checkOllamaRunning,
  startOllamaServe,
  getInstalledModels
};

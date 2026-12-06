const { exec, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const {
  OLLAMA_NUM_GPU,
  OLLAMA_GPU_RELEASE_DELAY_MS,
  OLLAMA_RUNNING_TIMEOUT_MS,
  OLLAMA_PS_TIMEOUT_MS,
  OLLAMA_TAGS_TIMEOUT_MS
} = require('./values.cjs');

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
    const timeout = setTimeout(() => controller.abort(), OLLAMA_RUNNING_TIMEOUT_MS);
    const response = await fetch('http://localhost:11434', { signal: controller.signal });
    clearTimeout(timeout);
    return response.ok;
  } catch (error) {
    return false;
  }
}

// PID of the Ollama process Orbit started — used to kill only our instance on exit.
let spawnedOllamaPid = null;

function startOllamaServe() {
  buildGpuEnv().then((gpuEnv) => {
    try {
      const exePath = getOllamaExePath();
      const child = spawn(exePath, ['serve'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: gpuEnv
      });
      spawnedOllamaPid = child.pid;
      child.on('error', (err) => {
        console.warn('[Ollama] Failed to start ollama serve:', err.message);
      });
      child.unref();
    } catch (err) {
      console.warn('[Ollama] startOllamaServe threw:', err.message);
    }
  }).catch((err) => {
    console.warn('[Ollama] buildGpuEnv failed, spawning with plain env:', err.message);
    try {
      const exePath = getOllamaExePath();
      const child = spawn(exePath, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true, env: process.env });
      spawnedOllamaPid = child.pid;
      child.on('error', () => {});
      child.unref();
    } catch {}
  });
}

/**
 * Kills only the Ollama process Orbit spawned, identified by PID.
 * Safe to call even if Ollama was never started (no-op).
 */
function killSpawnedOllama() {
  if (!spawnedOllamaPid) return;
  try {
    process.kill(spawnedOllamaPid);
  } catch {
    // Process already exited — nothing to do
  }
  spawnedOllamaPid = null;
}

// Cache the wmic result — only run once per Electron process lifetime.
let gpuProfileCache = null;

/**
 * Detects installed GPUs via wmic and returns the correct HSA_OVERRIDE_GFX_VERSION
 * for AMD iGPUs. Result is cached after the first call.
 */
async function detectGpuProfile() {
  if (gpuProfileCache !== null) return gpuProfileCache;

  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      gpuProfileCache = {};
      return resolve(gpuProfileCache);
    }

    exec('wmic path win32_VideoController get Name,AdapterRAM,PNPDeviceID /format:csv', (err, stdout) => {
      if (err) {
        gpuProfileCache = {};
        return resolve(gpuProfileCache);
      }

      const lines = stdout.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('Node'));
      let hsaVersion = '';

      for (const line of lines) {
        const name = line.toLowerCase();
        if (/780m|760m|rdna.?3|rx.?7[0-9]{3}|gfx11/.test(name)) {
          hsaVersion = '11.0.0'; break;
        }
        if (/680m|660m|rdna.?2|rx.?6[0-9]{3}|gfx10\.3/.test(name)) {
          hsaVersion = '10.3.0'; break;
        }
        if (/rdna.?1|rx.?5[0-9]{3}|vega|gfx10\.1/.test(name)) {
          hsaVersion = '10.1.0'; break;
        }
      }

      gpuProfileCache = { hsaVersion };
      resolve(gpuProfileCache);
    });
  });
}

/**
 * Builds a comprehensive environment object covering all GPU vendors.
 * Merges into process.env — never replaces it.
 */
async function buildGpuEnv() {
  const logicalCores = os.cpus().length;
  const physicalCores = Math.max(1, Math.round(logicalCores / 2));

  // Detect GPU vendor to set AMD-specific override version
  const { hsaVersion } = await detectGpuProfile();

  return {
    ...process.env,

    // ── Vulkan backend — works with Intel/AMD iGPUs, discrete AMD, Intel Arc ──
    OLLAMA_VULKAN: '1',

    // ── NVIDIA CUDA ──────────────────────────────────────────────────────────
    CUDA_VISIBLE_DEVICES: process.env.CUDA_VISIBLE_DEVICES ?? '0',

    // ── AMD ROCm / HIP ───────────────────────────────────────────────────────
    ROCR_VISIBLE_DEVICES:     process.env.ROCR_VISIBLE_DEVICES ?? 'all',
    HIP_VISIBLE_DEVICES:      process.env.HIP_VISIBLE_DEVICES  ?? 'all',
    // Only inject if we detected an AMD GPU; empty string is a no-op
    ...(hsaVersion ? { HSA_OVERRIDE_GFX_VERSION: hsaVersion } : {}),

    // ── Ollama GPU layer offloading ───────────────────────────────────────────
    // 999 = "use every layer available" across any backend (GPU/Vulkan/CPU fallback)
    OLLAMA_NUM_GPU: OLLAMA_NUM_GPU,
    // Don't reserve headroom — give inference the maximum possible VRAM
    OLLAMA_GPU_OVERHEAD: '0',

    // ── CPU thread tuning ────────────────────────────────────────────────────
    OLLAMA_NUM_THREADS: String(physicalCores),
    OLLAMA_FLASH_ATTENTION: '1',
    OLLAMA_KV_CACHE_TYPE: 'q8_0',

    // ── Throughput / lifetime ────────────────────────────────────────────────
    OLLAMA_KEEP_ALIVE: '24h',
    OLLAMA_MAX_LOADED_MODELS: '1',
    OLLAMA_NUM_PARALLEL: '1',
    // Prevent CORS rejections if the renderer talks to Ollama directly
    OLLAMA_ORIGINS: '*',
  };
}


/**
 * Kills any running Ollama daemon and respawns it with full GPU env vars.
 * This is needed if Ollama was already running before Orbit injected the env.
 */
async function killAndRestartOllamaServe() {
  return new Promise((resolve) => {
    const platform = process.platform;

    // Kill the old process by name so it releases any CUDA context it held
    const killCmd = platform === 'win32'
      ? 'taskkill /F /IM ollama.exe /T'
      : 'pkill -f "ollama serve"';

    exec(killCmd, () => {
      // Give the OS delay to fully release GPU resources before we respawn
      setTimeout(() => {
        startOllamaServe();
        resolve({ restarted: true });
      }, OLLAMA_GPU_RELEASE_DELAY_MS);
    });
  });
}



/**
 * Queries the Ollama /api/ps endpoint to find out which device (CPU vs GPU)
 * the currently running model is loaded onto.
 * Returns an object like: { gpu: true, device: 'cuda', vramUsed: 4294967296 }
 */
async function getOllamaGpuInfo() {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), OLLAMA_PS_TIMEOUT_MS);
    const response = await fetch('http://localhost:11434/api/ps', { signal: controller.signal });
    clearTimeout(timeout);
    if (!response.ok) return { gpu: false, device: 'cpu', vramUsed: 0 };
    const data = await response.json();
    const models = data.models || [];
    if (models.length === 0) return { gpu: false, device: 'unknown', vramUsed: 0 };
    // The first running model gives us device info
    const model = models[0];
    const device = (model.details?.families || []).join(',') || 'unknown';
    const isGpu = model.size_vram && model.size_vram > 0;
    return {
      gpu: isGpu,
      device: isGpu ? 'gpu' : 'cpu',
      vramUsed: model.size_vram || 0,
      ramUsed: model.size || 0,
    };
  } catch {
    return { gpu: false, device: 'unknown', vramUsed: 0 };
  }
}


async function getInstalledModels() {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), OLLAMA_TAGS_TIMEOUT_MS);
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
  killSpawnedOllama,
  killAndRestartOllamaServe,
  getInstalledModels,
  getOllamaGpuInfo,
  pullModel,
  chatStream,
  invalidateGpuCache: () => { gpuProfileCache = null; },
};

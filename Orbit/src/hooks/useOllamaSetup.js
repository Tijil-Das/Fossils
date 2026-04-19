import { useState, useEffect, useCallback } from 'react';

export function useOllamaSetup() {
  const [status, setStatus] = useState('checking'); // 'checking', 'not_installed', 'not_running', 'no_models', 'ready'
  const [capability, setCapability] = useState(null);
  const [installedModels, setInstalledModels] = useState([]);

  const checkSetup = useCallback(async () => {
    setStatus('checking');

    try {
      // 1. Get user capability (RAM, GPU, CPU)
      const cap = await window.system.getCapability();
      setCapability(cap);

      // 2. Check if Ollama is installed
      const isInstalled = await window.ollama.isInstalled();
      if (!isInstalled) {
        setStatus('not_installed');
        return;
      }

      // 3. Check if Ollama is running, start if not
      let isRunning = await window.ollama.isRunning();
      if (!isRunning) {
        await window.ollama.startServe();
        // Wait 2 seconds for server to spin up
        await new Promise(resolve => setTimeout(resolve, 2000));
        isRunning = await window.ollama.isRunning();
        
        if (!isRunning) {
          setStatus('not_running');
          return;
        }
      }

      // 4. Get installed models
      const models = await window.ollama.getModels();
      setInstalledModels(models || []);

      if (!models || models.length === 0) {
        setStatus('no_models');
      } else {
        setStatus('ready');
      }
    } catch (error) {
      console.error('Failed to run Ollama setup check:', error);
      // Fallback
      setStatus('not_running');
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const models = await window.ollama.getModels();
      setInstalledModels(models || []);
      
      if (!models || models.length === 0) {
        setStatus('no_models');
      } else {
        setStatus('ready');
      }
    } catch (error) {
      console.error('Failed to refresh Ollama models:', error);
    }
  }, []);

  useEffect(() => {
    checkSetup();
  }, [checkSetup]);

  return { status, capability, installedModels, refresh };
}

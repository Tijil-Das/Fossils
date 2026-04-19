import React, { useState, useEffect } from 'react';
import { MODELS, getModelPerformanceLabel } from '../../config/models.js';

let globalDownloadingId = null;
let globalProgress = { status: '', percent: null };

export default function ModelPicker({ capability, installedModels, onModelReady }) {
  const [downloadingId, setDownloadingId] = useState(globalDownloadingId);
  const [progress, setProgress] = useState(globalProgress);
  const [errorId, setErrorId] = useState(null);

  useEffect(() => {
    if (!window.ollama) return;
    
    let isMounted = true;

    if (window.ollama.removeAllListeners) {
      window.ollama.removeAllListeners('ollama:pullProgress');
      window.ollama.removeAllListeners('ollama:installProgress');
    }

    window.ollama.onPullProgress((data) => {
      globalDownloadingId = data.modelName;
      globalProgress = { status: data.status, percent: data.percent };
      if (isMounted) {
        setDownloadingId(data.modelName);
        setProgress(globalProgress);
      }
    });

    window.ollama.onInstallProgress((data) => {
      // Do NOT overwrite globalDownloadingId here!
      // This preserves the progress bar exactly on the model card the user originally clicked!
      globalProgress = { status: data.label, percent: data.percent };
      if (isMounted) {
        setProgress(globalProgress);
      }
    });

    return () => {
      isMounted = false;
    };
  }, []);

  const handleDownload = async (modelId) => {
    if (globalDownloadingId) return; // Completely guard against multiple clicks
    
    globalDownloadingId = modelId;
    setDownloadingId(modelId);
    setErrorId(null);

    try {
      const isInstalled = await window.ollama.isInstalled();
      if (!isInstalled) {
        setProgress({ status: 'Starting AI engine installation...', percent: 0 });
        await window.ollama.install();
        // Wait another 2 seconds to ensure the local server accepts connections before pulling
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      setProgress({ status: 'Starting download...', percent: 0 });
      // The pullModel IPC handler returns when completion/error finishes
      await window.ollama.pullModel(modelId);
      
      globalDownloadingId = null;
      globalProgress = { status: '', percent: null };
      setDownloadingId(null);
      setProgress(globalProgress);
      
      if (onModelReady) {
        onModelReady();
      }
    } catch (error) {
      console.error("Download failed", error);
      setErrorId(modelId);
      globalDownloadingId = null;
      setDownloadingId(null);
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto p-6 md:p-10 min-h-screen font-sans">
      <div className="mb-10 text-center">
        <h2 className="text-4xl font-extrabold text-white mb-3 tracking-tight">AI Model Library</h2>
        <div className="inline-flex items-center px-4 py-2 bg-blue-900/20 border border-blue-500/30 rounded-full">
          <svg className="w-5 h-5 text-blue-400 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z" />
          </svg>
          <span className="text-zinc-300 text-sm">
            System Check: <span className="font-bold text-white">{capability?.totalRAM} GB RAM</span> {capability?.vram > 0 && <span className="font-bold text-emerald-400"> • {capability?.vram}GB VRAM</span>} — compatible models highlighted
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
        {MODELS.map((model) => {
          const perf = getModelPerformanceLabel(model, capability);
          // Match by exactly its id, or id+":latest" which Ollama appends naturally
          const isInstalled = installedModels.some(
            m => m.name === model.id || m.name === `${model.id}:latest`
          );
          const isDownloading = downloadingId === model.id;
          const hasError = errorId === model.id;
          const disabled = downloadingId !== null && !isDownloading;

          return (
            <div 
              key={model.id} 
              className={`relative flex flex-col p-6 rounded-[24px] border backdrop-blur-xl transition-all duration-500
                ${perf.compatible 
                  ? 'bg-zinc-900/50 border-white/10 hover:bg-zinc-800/80 hover:border-white/20 hover:-translate-y-1 shadow-[0_8px_30px_rgb(0,0,0,0.4)]' 
                  : 'bg-zinc-950/60 border-red-900/20 opacity-75'}`}
            >
              <div className="flex justify-between items-start mb-4">
                <div>
                  <h3 className="text-2xl font-bold text-white tracking-tight mb-1">{model.name}</h3>
                  <p className="text-xs text-zinc-400 font-semibold uppercase tracking-widest">{model.maker}</p>
                </div>
                <div className="flex flex-col space-y-2 items-end">
                  <span className="px-3 py-1 text-xs font-bold bg-zinc-800 text-zinc-300 rounded-full whitespace-nowrap border border-zinc-700/50">
                    {model.sizeGB} GB
                  </span>
                  <span className="px-3 py-1 text-xs font-bold bg-purple-500/10 text-purple-300 rounded-full whitespace-nowrap border border-purple-500/20">
                    {model.tier}
                  </span>
                </div>
              </div>

              <div className="flex-grow">
                {model.description && (
                  <p className="text-sm text-zinc-400 mb-4 leading-relaxed">
                    {model.description}
                  </p>
                )}
                <div className="flex flex-wrap gap-2 mb-4">
                  {model.tags?.map(tag => (
                    <span key={tag} className="px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-zinc-800 text-zinc-300 rounded-lg border border-zinc-700/50">
                      {tag}
                    </span>
                  ))}
                  {model.contextLength && (
                    <span className="px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider bg-blue-900/20 text-blue-300 rounded-lg border border-blue-500/20">
                      {Math.round(model.contextLength/1000)}k Context
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-auto pt-6 border-t border-white/5">
                <div className="mb-5 flex items-center">
                  <div className={`w-2 h-2 rounded-full mr-2 ${perf.performanceColor.replace('text-', 'bg-')} shadow-[0_0_8px_currentColor]`}></div>
                  <span className={`text-sm font-semibold tracking-wide ${perf.performanceColor}`}>
                    {perf.performanceLabel}
                  </span>
                </div>

                {isDownloading ? (
                  <div className="w-full bg-zinc-950/80 p-4 rounded-2xl border border-zinc-800 shadow-inner">
                    <div className="flex justify-between text-xs text-blue-300 mb-3 font-semibold tracking-wide">
                      <span className="truncate mr-3">{progress.status || 'Downloading...'}</span>
                      <span className="shrink-0">{progress.percent !== null ? `${progress.percent.toFixed(1)}%` : '...'}</span>
                    </div>
                    <div className="w-full h-2 bg-zinc-900 rounded-full overflow-hidden shadow-inner">
                      <div 
                        className={`h-full bg-gradient-to-r from-blue-600 to-cyan-400 transition-all duration-300 ${progress.percent === null ? 'animate-pulse' : ''}`}
                        style={{ width: progress.percent !== null ? `${progress.percent}%` : '100%' }}
                      ></div>
                    </div>
                  </div>
                ) : hasError ? (
                  <div className="flex items-center justify-between bg-red-950/30 p-2 rounded-2xl border border-red-900/50">
                    <span className="text-red-400 text-sm font-bold ml-3">Download failed</span>
                    <button 
                      onClick={() => handleDownload(model.id)}
                      className="px-5 py-2 bg-red-500/20 text-red-300 text-sm font-bold rounded-xl hover:bg-red-500/30 transition-colors"
                    >
                      Retry
                    </button>
                  </div>
                ) : isInstalled ? (
                  <div className="w-full flex items-center justify-center py-3.5 bg-emerald-500/10 text-emerald-400 font-bold rounded-2xl border border-emerald-500/20 shadow-[0_0_20px_rgba(16,185,129,0.05)] text-sm tracking-wide">
                    <svg className="w-5 h-5 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                    </svg>
                    Downloaded
                  </div>
                ) : (
                  <button
                    onClick={() => handleDownload(model.id)}
                    disabled={disabled || !perf.compatible}
                    className={`w-full py-3.5 rounded-2xl font-bold text-sm tracking-wide transition-all duration-300 flex justify-center items-center ${
                      disabled 
                        ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed opacity-50' 
                        : perf.compatible
                          ? 'bg-white text-black hover:bg-zinc-200'
                          : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 border border-zinc-700'
                    }`}
                  >
                    <svg className="w-4 h-4 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                    </svg>
                    Download
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

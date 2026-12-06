export const MODELS = [
  { id: 'gemma3:1b',      name: 'Gemma 3 1B',       maker: 'Google',    sizeGB: 0.8,  minRAMGB: 4,  tier: 'ultra-light', tags: ['fast', 'multilingual', 'efficient'], contextLength: 8192 },
  { id: 'llama3.2:1b',    name: 'Llama 3.2 1B',     maker: 'Meta',      sizeGB: 1.3,  minRAMGB: 4,  tier: 'ultra-light', tags: ['fast', 'creative', 'efficient'], contextLength: 128000 },
  { id: 'qwen2.5:1.5b',   name: 'Qwen 2.5 1.5B',    maker: 'Alibaba',   sizeGB: 1.0,  minRAMGB: 6,  tier: 'light',       tags: ['coding', 'multilingual', 'fast'], contextLength: 32768 },
  {
    id: 'gemma3:4b',
    name: 'Gemma 3 4B',
    maker: 'Google',
    sizeGB: 3.3,
    minRAMGB: 8,
    tier: 'light',
    description: 'Google\'s latest Gemma 4 generation, 4B parameter model. Strong reasoning and instruction following.',
    tags: ['smart', 'logical', 'powerful'],
    contextLength: 8192
  },
  { id: 'phi3:mini',      name: 'Phi-3 Mini',       maker: 'Microsoft', sizeGB: 2.3,  minRAMGB: 8,  tier: 'light',       tags: ['coding', 'logical', 'efficient'], contextLength: 4096 },
  { id: 'llama3.2:3b',    name: 'Llama 3.2 3B',     maker: 'Meta',      sizeGB: 2.0,  minRAMGB: 12, tier: 'mid',         tags: ['smart', 'creative', 'fast'], contextLength: 128000 },
  { id: 'mistral:7b',     name: 'Mistral 7B',       maker: 'Mistral',   sizeGB: 4.1,  minRAMGB: 16, tier: 'mid',         tags: ['creative', 'logical', 'multilingual'], contextLength: 32768 },
  { id: 'llama3.1:8b',    name: 'Llama 3.1 8B',     maker: 'Meta',      sizeGB: 4.7,  minRAMGB: 16, tier: 'mid',         tags: ['smart', 'powerful', 'creative'], contextLength: 128000 },
  { id: 'gemma3:9b',      name: 'Gemma 3 9B',       maker: 'Google',    sizeGB: 5.5,  minRAMGB: 20, tier: 'powerful',    tags: ['smart', 'logical', 'powerful'], contextLength: 8192 },
  { id: 'qwen2.5:14b',    name: 'Qwen 2.5 14B',     maker: 'Alibaba',   sizeGB: 9.0,  minRAMGB: 24, tier: 'powerful',    tags: ['coding', 'multilingual', 'smart'], contextLength: 32768 },
  { id: 'llama3.3:70b',   name: 'Llama 3.3 70B',    maker: 'Meta',      sizeGB: 43.0, minRAMGB: 48, tier: 'beast',       tags: ['beast', 'smart', 'creative'], contextLength: 128000 }
];

export function getModelPerformanceLabel(model, capability) {
  if (!capability) return { compatible: false, performanceLabel: 'Checking...', performanceColor: 'text-zinc-500' };
  
  const { totalRAM, freeRAM, cpuCores, vram } = capability;
  
  if (totalRAM < model.minRAMGB) {
    return {
      compatible: false,
      performanceLabel: 'Not recommended — insufficient RAM',
      performanceColor: 'text-red-500'
    };
  } else if (cpuCores < 4) {
    return {
      compatible: true,
      performanceLabel: 'Slow but works (CPU constrained)',
      performanceColor: 'text-orange-400'
    };
  } else if (freeRAM < model.sizeGB + 1) {
    return {
      compatible: true,
      performanceLabel: 'Close other apps to free memory',
      performanceColor: 'text-orange-400'
    };
  } else if (vram >= 4) {
      return {
      compatible: true,
      performanceLabel: 'Runs great (GPU accelerated)',
      performanceColor: 'text-green-500'
    };
  } else if (totalRAM < model.minRAMGB * 1.5) {
    return {
      compatible: true,
      performanceLabel: 'Compatible (may be slow)',
      performanceColor: 'text-yellow-500'
    };
  } else {
    return {
      compatible: true,
      performanceLabel: 'Good performance on this machine',
      performanceColor: 'text-green-400'
    };
  }
}

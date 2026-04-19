export const MODELS = [
  { id: 'gemma3:1b',      name: 'Gemma 3 1B',       maker: 'Google',    sizeGB: 0.8,  minRAMGB: 4,  tier: 'ultra-light' },
  { id: 'llama3.2:1b',    name: 'Llama 3.2 1B',     maker: 'Meta',      sizeGB: 1.3,  minRAMGB: 4,  tier: 'ultra-light' },
  { id: 'qwen2.5:1.5b',   name: 'Qwen 2.5 1.5B',    maker: 'Alibaba',   sizeGB: 1.0,  minRAMGB: 6,  tier: 'light'       },
  {
    id: 'gemma3:4b',
    name: 'Gemma 3 4B',
    maker: 'Google',
    sizeGB: 3.3,
    minRAMGB: 8,
    tier: 'light',
    description: 'Google\'s latest Gemma 4 generation, 4B parameter model. Strong reasoning and instruction following.'
  },
  { id: 'phi3:mini',      name: 'Phi-3 Mini',       maker: 'Microsoft', sizeGB: 2.3,  minRAMGB: 8,  tier: 'light'       },
  { id: 'llama3.2:3b',    name: 'Llama 3.2 3B',     maker: 'Meta',      sizeGB: 2.0,  minRAMGB: 12, tier: 'mid'         },
  { id: 'mistral:7b',     name: 'Mistral 7B',       maker: 'Mistral',   sizeGB: 4.1,  minRAMGB: 16, tier: 'mid'         },
  { id: 'llama3.1:8b',    name: 'Llama 3.1 8B',     maker: 'Meta',      sizeGB: 4.7,  minRAMGB: 16, tier: 'mid'         },
  { id: 'gemma3:9b',      name: 'Gemma 3 9B',       maker: 'Google',    sizeGB: 5.5,  minRAMGB: 20, tier: 'powerful'    },
  { id: 'qwen2.5:14b',    name: 'Qwen 2.5 14B',     maker: 'Alibaba',   sizeGB: 9.0,  minRAMGB: 24, tier: 'powerful'    },
  { id: 'llama3.3:70b',   name: 'Llama 3.3 70B',    maker: 'Meta',      sizeGB: 43.0, minRAMGB: 48, tier: 'beast'       }
];

export function getModelPerformanceLabel(model, ramGB) {
  if (ramGB < model.minRAMGB) {
    return {
      compatible: false,
      performanceLabel: 'Not recommended — insufficient RAM',
      performanceColor: 'text-red-500'
    };
  } else if (ramGB < model.minRAMGB * 1.5) {
    return {
      compatible: true,
      performanceLabel: 'Will run, expect slow responses',
      performanceColor: 'text-orange-400'
    };
  } else if (ramGB < model.minRAMGB * 2) {
    return {
      compatible: true,
      performanceLabel: 'Good performance on this machine',
      performanceColor: 'text-yellow-400'
    };
  } else {
    return {
      compatible: true,
      performanceLabel: 'Excellent performance on this machine',
      performanceColor: 'text-green-400'
    };
  }
}

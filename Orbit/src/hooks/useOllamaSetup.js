import { useState, useEffect, useCallback } from 'react';

export function useOllamaSetup() {
  return {
    status: 'disabled',
    capability: null,
    installedModels: [],
    refresh: () => {}
  };
}

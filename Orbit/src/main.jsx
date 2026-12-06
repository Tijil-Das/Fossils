import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { AgentCommandBus } from './lib/agent/AgentCommandBus'
import { AgentContext } from './lib/agent/AgentContext'

// Initialize Global Agent IPC Listeners
const setupAgentListeners = () => {
  if (window.require) {
    const { ipcRenderer } = window.require('electron');

    // 1. Provide Context to the Agent
    ipcRenderer.on('agent:get-context', () => {
      console.log('[React IPC] Agent requested context snapshot.');
      const snapshot = AgentContext.getSnapshot();
      // In renderer, reply via ipcRenderer.send (not event.sender.send)
      ipcRenderer.send('agent:get-context-reply', { success: true, data: snapshot });
    });

    // 2. Execute UI Command
    ipcRenderer.on('agent:execute-command', async (_event, command) => {
      console.log('[React IPC] Received Command from Agent:', command);
      try {
        const result = await AgentCommandBus.dispatch(command);
        ipcRenderer.send('agent:execute-command-reply', result);
      } catch (err) {
        ipcRenderer.send('agent:execute-command-reply', { success: false, error: err.message });
      }
    });

    console.log('[React IPC] Agent listeners initialized.');
  }
};

setupAgentListeners();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

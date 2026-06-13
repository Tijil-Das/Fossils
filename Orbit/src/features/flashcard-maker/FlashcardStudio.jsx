import React, { useEffect } from 'react';
import { useFlashcardStore } from './store/useFlashcardStore';
import DeckSidebar from './components/DeckSidebar';
import EditorPanel from './components/EditorPanel';
import PreviewPanel from './components/PreviewPanel';

export default function FlashcardStudio() {
  const initActiveCard = useFlashcardStore((state) => state.initActiveCard);

  useEffect(() => {
    initActiveCard();
  }, [initActiveCard]);

  return (
    <div className="h-full w-full bg-[#f8f9fa] flex text-zinc-900 overflow-hidden font-sans">
      {/* Sidebar for Deck Management */}
      <div className="w-64 border-r border-zinc-200 bg-white flex-shrink-0 flex flex-col shadow-sm z-10">
        <DeckSidebar />
      </div>

      {/* Main Workspace - Two Panel Layout */}
      <div className="flex-1 flex bg-[#f4f5f7]">
        {/* Left: Editor Panel */}
        <div className="flex-1 min-w-[400px] border-r border-zinc-200 overflow-y-auto">
          <EditorPanel />
        </div>

        {/* Right: Preview Panel */}
        <div className="flex-1 min-w-[400px] overflow-y-auto relative bg-[#eceef1]">
          <PreviewPanel />
        </div>
      </div>
    </div>
  );
}

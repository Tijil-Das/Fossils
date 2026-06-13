import React from 'react';
import { useFlashcardStore } from '../store/useFlashcardStore';
import { Image, Code, Type, Sigma } from 'lucide-react';

export default function EditorPanel() {
  const { cards, activeCardId, updateCardSide } = useFlashcardStore();
  const activeCard = cards.find(c => c.id === activeCardId);

  if (!activeCard) {
    return (
      <div className="h-full flex items-center justify-center text-zinc-400">
        Select a card to edit
      </div>
    );
  }

  const handleTextChange = (side, text) => {
    // Basic text update for now (assuming first block is text)
    const newBlocks = [...activeCard[side]];
    newBlocks[0].content = text;
    updateCardSide(activeCard.id, side, newBlocks);
  };

  return (
    <div className="h-full flex flex-col bg-white">
      <div className="p-4 border-b border-zinc-100 flex items-center justify-between bg-white sticky top-0 z-10">
        <h2 className="text-lg font-bold text-zinc-800">Editor</h2>
        {/* Formatting Toolbar */}
        <div className="flex gap-1">
          <button className="p-2 text-zinc-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors" title="Add Text">
            <Type size={18} />
          </button>
          <button className="p-2 text-zinc-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors" title="Add Math (KaTeX)">
            <Sigma size={18} />
          </button>
          <button className="p-2 text-zinc-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors" title="Add Code Block">
            <Code size={18} />
          </button>
          <button className="p-2 text-zinc-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors" title="Add Image">
            <Image size={18} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-8">
        {/* Front Editor */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold uppercase tracking-wider text-blue-500">Front</h3>
            <button className="text-xs text-blue-500 font-medium hover:underline bg-blue-50 px-2 py-1 rounded-md">
              ✨ Auto-Generate Back
            </button>
          </div>
          <div className="min-h-[150px] p-4 bg-zinc-50 border border-zinc-200 rounded-xl focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 transition-all shadow-sm">
             <textarea 
               value={activeCard.front[0]?.content || ''}
               onChange={(e) => handleTextChange('front', e.target.value)}
               placeholder="What is the powerhouse of the cell?"
               className="w-full h-full min-h-[120px] bg-transparent resize-none outline-none text-zinc-800 placeholder-zinc-400"
             />
          </div>
        </section>

        {/* Back Editor */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold uppercase tracking-wider text-emerald-500">Back</h3>
          </div>
          <div className="min-h-[150px] p-4 bg-zinc-50 border border-zinc-200 rounded-xl focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20 transition-all shadow-sm">
             <textarea 
               value={activeCard.back[0]?.content || ''}
               onChange={(e) => handleTextChange('back', e.target.value)}
               placeholder="The Mitochondria."
               className="w-full h-full min-h-[120px] bg-transparent resize-none outline-none text-zinc-800 placeholder-zinc-400"
             />
          </div>
        </section>
      </div>
    </div>
  );
}

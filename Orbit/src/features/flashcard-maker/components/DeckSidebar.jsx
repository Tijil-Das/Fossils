import React from 'react';
import { useFlashcardStore } from '../store/useFlashcardStore';
import { Plus, Trash2, GripVertical, Download } from 'lucide-react';
import { exportDeckToHTML } from '../utils/exportToHTML';

export default function DeckSidebar() {
  const { deck, cards, activeCardId, addCard, deleteCard, setActiveCard, updateDeck } = useFlashcardStore();

  return (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-zinc-100 shrink-0 bg-white">
        <input 
          type="text" 
          value={deck.title}
          onChange={(e) => updateDeck({ title: e.target.value })}
          className="text-lg font-bold w-full outline-none bg-transparent mb-1 text-zinc-800 placeholder-zinc-400"
          placeholder="Deck Title"
        />
        <p className="text-xs text-zinc-500">{cards.length} Cards</p>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2 bg-[#fafafa]">
        {cards.map((card, idx) => (
          <div 
            key={card.id}
            onClick={() => setActiveCard(card.id)}
            className={`group relative flex items-center p-3 rounded-xl border transition-all cursor-pointer shadow-sm
              ${activeCardId === card.id 
                ? 'bg-blue-50/50 border-blue-200 shadow-blue-100/50' 
                : 'bg-white border-zinc-100 hover:border-zinc-200 hover:shadow-md'
              }
            `}
          >
            <div className="text-zinc-400 mr-2 cursor-grab opacity-50 hover:opacity-100 transition-opacity">
              <GripVertical size={16} />
            </div>
            
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-zinc-700 truncate">
                Card {idx + 1}
              </p>
              <p className="text-xs text-zinc-400 truncate">
                {card.front[0]?.content || 'Empty front...'}
              </p>
            </div>

            <button 
              onClick={(e) => {
                e.stopPropagation();
                deleteCard(card.id);
              }}
              className="text-red-400 opacity-0 group-hover:opacity-100 hover:bg-red-50 p-1.5 rounded-md transition-all ml-2"
            >
              <Trash2 size={14} />
            </button>
          </div>
        ))}
      </div>

      <div className="p-3 border-t border-zinc-100 bg-white shrink-0 space-y-2">
        <button 
          onClick={addCard}
          className="w-full flex items-center justify-center gap-2 py-2.5 bg-blue-50 hover:bg-blue-100 text-blue-600 font-medium rounded-xl transition-colors"
        >
          <Plus size={18} />
          <span>Add Card</span>
        </button>
        
        <button 
          onClick={() => exportDeckToHTML(deck, cards)}
          className="w-full flex items-center justify-center gap-2 py-2.5 bg-zinc-900 hover:bg-zinc-800 text-white font-medium rounded-xl transition-colors shadow-md"
        >
          <Download size={18} />
          <span>Export as HTML</span>
        </button>
      </div>
    </div>
  );
}

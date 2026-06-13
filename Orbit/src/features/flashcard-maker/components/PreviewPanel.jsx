import React, { useState } from 'react';
import { useFlashcardStore } from '../store/useFlashcardStore';
import { RefreshCw } from 'lucide-react';

export default function PreviewPanel() {
  const { cards, activeCardId } = useFlashcardStore();
  const [isFlipped, setIsFlipped] = useState(false);

  const activeCard = cards.find(c => c.id === activeCardId);

  // Reset flip state when active card changes
  React.useEffect(() => {
    setIsFlipped(false);
  }, [activeCardId]);

  if (!activeCard) return null;

  return (
    <div className="h-full flex flex-col">
      <div className="p-4 flex items-center justify-between sticky top-0 z-10 bg-transparent">
        <h2 className="text-lg font-bold text-zinc-800 drop-shadow-sm">Live Preview</h2>
        <button 
          onClick={() => setIsFlipped(!isFlipped)}
          className="flex items-center gap-2 px-3 py-1.5 bg-white border border-zinc-200 rounded-lg shadow-sm hover:shadow-md hover:bg-zinc-50 transition-all text-sm font-medium text-zinc-700"
        >
          <RefreshCw size={14} className={isFlipped ? 'rotate-180 transition-transform duration-500' : 'transition-transform duration-500'} />
          Flip Card
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center p-8">
        {/* Card Container (Perspective) */}
        <div 
          className="relative w-full max-w-md aspect-[4/3] cursor-pointer group"
          style={{ perspective: '1000px' }}
          onClick={() => setIsFlipped(!isFlipped)}
        >
          {/* Card Inner (handles 3D flip) */}
          <div 
            className={`w-full h-full transition-transform duration-700 shadow-2xl rounded-3xl ${isFlipped ? 'rotate-y-180' : ''}`}
            style={{ 
              transformStyle: 'preserve-3d',
              transform: isFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)'
            }}
          >
            
            {/* Front Side */}
            <div 
              className="absolute inset-0 bg-white rounded-3xl p-8 flex flex-col justify-center items-center text-center border-2 border-zinc-100"
              style={{ backfaceVisibility: 'hidden' }}
            >
              <div className="absolute top-4 left-4 text-xs font-bold text-zinc-300 uppercase tracking-widest">Front</div>
              <div className="prose prose-zinc w-full">
                {activeCard.front[0]?.content ? (
                  <p className="text-2xl font-medium text-zinc-800 leading-relaxed">
                    {activeCard.front[0].content}
                  </p>
                ) : (
                  <p className="text-xl text-zinc-300 italic">Front is empty...</p>
                )}
              </div>
            </div>

            {/* Back Side */}
            <div 
              className="absolute inset-0 bg-zinc-900 rounded-3xl p-8 flex flex-col justify-center items-center text-center border-2 border-zinc-800"
              style={{ 
                backfaceVisibility: 'hidden',
                transform: 'rotateY(180deg)'
              }}
            >
              <div className="absolute top-4 right-4 text-xs font-bold text-zinc-600 uppercase tracking-widest">Back</div>
              <div className="prose prose-invert w-full">
                {activeCard.back[0]?.content ? (
                  <p className="text-2xl font-medium text-white leading-relaxed">
                    {activeCard.back[0].content}
                  </p>
                ) : (
                  <p className="text-xl text-zinc-600 italic">Back is empty...</p>
                )}
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>
  );
}

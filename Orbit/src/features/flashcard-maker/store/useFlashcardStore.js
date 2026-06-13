import { create } from 'zustand';

// Initial state for a blank card
const createBlankCard = () => ({
  id: crypto.randomUUID(),
  front: [
    { id: crypto.randomUUID(), type: 'text', content: '' } // Example blocks: text, image, katex, code
  ],
  back: [
    { id: crypto.randomUUID(), type: 'text', content: '' }
  ]
});

export const useFlashcardStore = create((set, get) => ({
  deck: {
    id: crypto.randomUUID(),
    title: 'Untitled Deck',
    description: '',
    theme: 'default'
  },
  cards: [createBlankCard()],
  activeCardId: null,

  // History for Undo/Redo
  past: [],
  future: [],

  // --- ACTIONS ---

  // Deck metadata
  updateDeck: (updates) => set((state) => ({ deck: { ...state.deck, ...updates } })),

  // Card Management
  setActiveCard: (id) => set({ activeCardId: id }),

  addCard: () => set((state) => {
    const newCard = createBlankCard();
    return {
      cards: [...state.cards, newCard],
      activeCardId: newCard.id,
      // push history
      past: [...state.past, { cards: state.cards, activeCardId: state.activeCardId }],
      future: []
    };
  }),

  deleteCard: (id) => set((state) => {
    if (state.cards.length <= 1) return state; // Don't delete the last card
    const newCards = state.cards.filter(c => c.id !== id);
    const newActiveId = state.activeCardId === id ? newCards[0].id : state.activeCardId;
    return {
      cards: newCards,
      activeCardId: newActiveId,
      past: [...state.past, { cards: state.cards, activeCardId: state.activeCardId }],
      future: []
    };
  }),

  reorderCards: (newCards) => set((state) => ({
    cards: newCards,
    past: [...state.past, { cards: state.cards, activeCardId: state.activeCardId }],
    future: []
  })),

  // Block Content Editing
  updateCardSide: (cardId, side, newBlocks) => set((state) => {
    const newCards = state.cards.map(c => 
      c.id === cardId ? { ...c, [side]: newBlocks } : c
    );
    return {
      cards: newCards,
      past: [...state.past, { cards: state.cards, activeCardId: state.activeCardId }],
      future: []
    };
  }),

  // Undo/Redo (Basic implementation)
  undo: () => set((state) => {
    if (state.past.length === 0) return state;
    const previous = state.past[state.past.length - 1];
    const newPast = state.past.slice(0, state.past.length - 1);
    return {
      past: newPast,
      future: [{ cards: state.cards, activeCardId: state.activeCardId }, ...state.future],
      cards: previous.cards,
      activeCardId: previous.activeCardId
    };
  }),

  redo: () => set((state) => {
    if (state.future.length === 0) return state;
    const next = state.future[0];
    const newFuture = state.future.slice(1);
    return {
      past: [...state.past, { cards: state.cards, activeCardId: state.activeCardId }],
      future: newFuture,
      cards: next.cards,
      activeCardId: next.activeCardId
    };
  }),

  // Setup initial active card if none
  initActiveCard: () => {
    const state = get();
    if (!state.activeCardId && state.cards.length > 0) {
      set({ activeCardId: state.cards[0].id });
    }
  }
}));

/**
 * Generates a self-contained offline HTML file for a flashcard deck.
 */
export function generateOfflineHTML(deck, cards) {
  const css = `
    body { font-family: system-ui, -apple-system, sans-serif; background: #f4f5f7; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; margin: 0; color: #18181b; }
    .deck-title { font-size: 24px; font-weight: bold; margin-bottom: 20px; text-align: center; }
    .card-container { perspective: 1000px; width: 100%; max-width: 600px; aspect-ratio: 4/3; margin-bottom: 20px; cursor: pointer; }
    .card { width: 100%; height: 100%; position: relative; transition: transform 0.6s; transform-style: preserve-3d; }
    .card.is-flipped { transform: rotateY(180deg); }
    .card-face { position: absolute; width: 100%; height: 100%; backface-visibility: hidden; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 2rem; border-radius: 24px; box-shadow: 0 10px 30px rgba(0,0,0,0.1); box-sizing: border-box; text-align: center; }
    .card-front { background: white; border: 2px solid #e4e4e7; }
    .card-back { background: #18181b; color: white; transform: rotateY(180deg); border: 2px solid #27272a; }
    .controls { display: flex; gap: 10px; margin-top: 20px; }
    button { padding: 10px 20px; border: none; border-radius: 8px; background: #3b82f6; color: white; cursor: pointer; font-weight: bold; font-size: 16px; transition: background 0.2s; }
    button:hover { background: #2563eb; }
    button:disabled { background: #a1a1aa; cursor: not-allowed; }
    .label { position: absolute; top: 16px; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 2px; }
    .card-front .label { left: 16px; color: #a1a1aa; }
    .card-back .label { right: 16px; color: #52525b; }
    .content { font-size: 24px; line-height: 1.5; }
  `;

  // Inject cards as JSON
  const script = `
    const cards = ${JSON.stringify(cards)};
    let currentIndex = 0;

    const cardEl = document.getElementById('card');
    const frontContent = document.getElementById('front-content');
    const backContent = document.getElementById('back-content');
    const prevBtn = document.getElementById('prev-btn');
    const nextBtn = document.getElementById('next-btn');
    const progress = document.getElementById('progress');

    function updateCard() {
      cardEl.classList.remove('is-flipped');
      setTimeout(() => {
        const card = cards[currentIndex];
        frontContent.innerHTML = card.front[0]?.content || '<span style="color:#a1a1aa;font-style:italic">Empty</span>';
        backContent.innerHTML = card.back[0]?.content || '<span style="color:#52525b;font-style:italic">Empty</span>';
        progress.textContent = (currentIndex + 1) + ' / ' + cards.length;
        
        prevBtn.disabled = currentIndex === 0;
        nextBtn.disabled = currentIndex === cards.length - 1;
      }, 150);
    }

    cardEl.addEventListener('click', () => {
      cardEl.classList.toggle('is-flipped');
    });

    prevBtn.addEventListener('click', () => {
      if (currentIndex > 0) { currentIndex--; updateCard(); }
    });

    nextBtn.addEventListener('click', () => {
      if (currentIndex < cards.length - 1) { currentIndex++; updateCard(); }
    });

    document.addEventListener('keydown', (e) => {
      if (e.code === 'Space') { cardEl.classList.toggle('is-flipped'); e.preventDefault(); }
      if (e.code === 'ArrowLeft' && currentIndex > 0) { currentIndex--; updateCard(); }
      if (e.code === 'ArrowRight' && currentIndex < cards.length - 1) { currentIndex++; updateCard(); }
    });

    // Init
    updateCard();
  `;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${deck.title}</title>
  <style>${css}</style>
</head>
<body>
  <div class="deck-title">${deck.title}</div>
  
  <div class="card-container">
    <div class="card" id="card">
      <div class="card-face card-front">
        <div class="label">Front</div>
        <div class="content" id="front-content"></div>
      </div>
      <div class="card-face card-back">
        <div class="label">Back</div>
        <div class="content" id="back-content"></div>
      </div>
    </div>
  </div>

  <div style="font-weight: bold; color: #71717a;" id="progress"></div>

  <div class="controls">
    <button id="prev-btn">Previous</button>
    <button id="next-btn">Next</button>
  </div>

  <p style="margin-top: 30px; color: #a1a1aa; font-size: 14px;">
    Use <strong>Left/Right Arrows</strong> to navigate, <strong>Space</strong> to flip.
  </p>

  <script>${script}</script>
</body>
</html>`;
}

export function exportDeckToHTML(deck, cards) {
  const html = generateOfflineHTML(deck, cards);
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  
  const a = document.createElement('a');
  a.href = url;
  a.download = `${deck.title.replace(/[^a-z0-9]/gi, '_').toLowerCase() || 'deck'}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

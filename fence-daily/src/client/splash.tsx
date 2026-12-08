import './index.css';

import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// Fallback feed card: only used if the "default" entrypoint in devvit.json is
// switched back to splash.html (the game normally plays inline).
export const Splash = () => (
  <div className="splash">
    <div className="wall" aria-hidden="true" />
    <div className="fence" aria-hidden="true" />
    <div className="grass" aria-hidden="true" />
    <div className="content">
      <h1 className="logo">FENCE</h1>
      <p className="tagline">Three fences a day. Each one is harder.</p>
      <button
        className="btn primary"
        onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}
      >
        Play
      </button>
    </div>
  </div>
);

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Splash />
    </StrictMode>
  );
}

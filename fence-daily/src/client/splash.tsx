import './index.css';

import { requestExpandedMode } from '@devvit/web/client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { getToday } from '../shared/fence';

const today = getToday();

export const Splash = () => (
  <div className="splash">
    <div className="wall" aria-hidden="true" />
    <div className="fence" aria-hidden="true" />
    <div className="grass" aria-hidden="true" />
    <div className="content">
      <h1 className="logo">FENCE</h1>
      <div className="meta">
        <b>#{today.dayNum}</b>
        <span>{today.label}</span>
      </div>
      <button
        className="btn primary"
        onClick={(e) => requestExpandedMode(e.nativeEvent, 'game')}
      >
        PLAY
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

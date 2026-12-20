import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';

if (import.meta.hot && typeof window !== 'undefined') {
  const target = window.parent || window;
  import.meta.hot.on('vite:afterUpdate', (payload) => {
    const files = (payload?.updates || []).map((u) => u.path).filter(Boolean);
    target.postMessage({
      source: 'shaper-vite-hmr',
      type: 'afterUpdate',
      files,
      timestamp: new Date().toISOString(),
    }, '*');
  });
  import.meta.hot.on('vite:error', (payload) => {
    target.postMessage({
      source: 'shaper-vite-hmr',
      type: 'error',
      message: payload?.err?.message || 'Vite compile error',
      timestamp: new Date().toISOString(),
    }, '*');
  });
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

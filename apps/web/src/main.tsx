import React from 'react';
import ReactDOM from 'react-dom/client';
import { fetchSession } from './lib/api';
import App from './App';
import './styles/main.css';
import './styles/parlor-craft.css';
import './styles/phone.css';

// Kick off session bootstrap immediately in parallel with initial React render!
void fetchSession().catch(() => {});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

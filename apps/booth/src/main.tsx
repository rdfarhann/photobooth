import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './pwa';
import { recover } from './session-store/booth-store';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Elemen #root tidak ada');
void recover();
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

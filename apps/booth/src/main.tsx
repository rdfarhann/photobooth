import '@fontsource/bowlby-one';
import '@fontsource-variable/hanken-grotesk';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Elemen #root tidak ada');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

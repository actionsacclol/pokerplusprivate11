import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ToastProvider } from './state/ToastProvider';
import { ModalProvider } from './state/ModalProvider';
import { AppStateProvider } from './state/AppStateProvider';
import './index.css';

// Standard provider nesting (kryptguidelines §3.7): toasts outermost so every
// layer below can report, modals next so state changes can ask before acting.
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ToastProvider>
      <ModalProvider>
        <AppStateProvider>
          <App />
        </AppStateProvider>
      </ModalProvider>
    </ToastProvider>
  </React.StrictMode>,
);

import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/tokens.css';
import './styles/cyber.css';
import { ErrorBoundary } from './ui/components/ErrorBoundary';
import App from './App';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);

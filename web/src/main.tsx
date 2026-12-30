import { createRoot } from 'react-dom/client';
import { finishSignIn } from '@tensorpass/aiconnect/callback';
import { AiConnectProvider } from '@tensorpass/aiconnect-react';
import '@tensorpass/aiconnect-react/styles.css';
import { aiConnectClient } from './ai/client.ts';
import { App } from './App.tsx';
import './styles.css';

const pathname = typeof window !== 'undefined' ? window.location.pathname.replace(/\/+$/, '') : '';
if (pathname === '/callback') {
  const outcome = finishSignIn();
  if (outcome === 'none') {
    window.location.replace('/app');
  }
} else {
  createRoot(document.getElementById('root')!).render(
    <AiConnectProvider client={aiConnectClient} locale="en">
      <App />
    </AiConnectProvider>,
  );
}

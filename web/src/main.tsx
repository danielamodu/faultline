import { createRoot } from 'react-dom/client';
import { AiConnectProvider } from '@tensorpass/aiconnect-react';
import '@tensorpass/aiconnect-react/styles.css';
import { aiConnectClient } from './ai/client.ts';
import { App } from './App.tsx';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <AiConnectProvider client={aiConnectClient} locale="en">
    <App />
  </AiConnectProvider>,
);

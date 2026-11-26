import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import './styles/tokens.css';
import './styles/metro-motion.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/print.css';

import { applyTheme, getSavedTheme } from './lib/theme.js';
import { initDeviceDetection } from './lib/device.js';
import App from './App.jsx';

applyTheme(getSavedTheme());
initDeviceDetection();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15_000,
    },
  },
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);

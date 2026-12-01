import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register Service Worker for full offline caching of app shell, scanner, and Excel libs
registerSW({
  immediate: true,
  onOfflineReady() {
    // App assets cached and ready for 100% offline warehouse use
  },
});

createRoot(document.getElementById('root')!).render(<App />);

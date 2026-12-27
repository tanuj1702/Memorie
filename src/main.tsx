import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

registerSW({
  immediate: true,
  onOfflineReady() {
    // App shell is cached and ready for offline use on Android and desktop.
  },
});

createRoot(document.getElementById('root')!).render(<App />);

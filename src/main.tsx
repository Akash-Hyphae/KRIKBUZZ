import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register Service Worker for offline scorecard caching and PWA wicket notifications
registerSW({
  immediate: true,
  onRegisteredSW() {
    // Service worker active for offline scorecard and notification delivery
  },
  onRegisterError(err) {
    console.warn('[pwa] Service worker registration skipped:', err);
  },
});

createRoot(document.getElementById('root')!).render(<App />);

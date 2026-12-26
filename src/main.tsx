import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {AppErrorBoundary} from './components/AppErrorBoundary';
import {installClientErrorReporting} from './services/clientErrors';
import './services/fonts';
import './index.css';
import './services/lottieSetup';
import {completeAppHandoff} from './services/appHandoff';

installClientErrorReporting();

// Keep the app itself on the device so saved books open without internet.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}

// The Android app may arrive with a sign-in token; finish that before drawing.
void completeAppHandoff().finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    </StrictMode>,
  );
});

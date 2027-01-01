import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import AppMobile from './AppMobile';
import AppDesktop from './AppDesktop';
import AppNative from './AppNative';
import { ErrorBoundary } from './components/ErrorBoundary';
import { installGlobalErrorGuards } from './lib/errorGuard';
import { preloadSavedLocale } from './lib/i18n';
import './index.css';

// Pasang penjaga error SEBELUM app jalan, supaya pengguna nggak pernah lihat teks error mentah
installGlobalErrorGuards();

function isMobileDevice(): boolean {
  const touchScreen = window.matchMedia('(pointer: coarse)').matches;
  const smallScreen = window.matchMedia('(max-width: 768px)').matches;
  const mobileUA = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const score = [touchScreen, smallScreen, mobileUA].filter(Boolean).length;
  return score >= 2;
}

const App = Capacitor.isNativePlatform()
  ? AppNative
  : (isMobileDevice() ? AppMobile : AppDesktop);

// Muat bahasa terakhir dulu (berkas kecil, maks 1,5 detik), baru gambar aplikasi → tidak ada kedip bahasa Inggris.
void preloadSavedLocale().finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
});

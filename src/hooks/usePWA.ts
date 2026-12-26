import { useCallback, useEffect, useState } from 'react';
import type { WicketAlertPayload } from '../types.ts';

const WICKET_ALERTS_KEY = 'krikbuzz:wicket-alerts-enabled';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}

export function useWicketNotifications() {
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const [permission, setPermission] = useState<NotificationPermission>(
    supported ? Notification.permission : 'denied'
  );
  const [enabled, setEnabled] = useState<boolean>(() => {
    if (!supported) return false;
    try {
      return localStorage.getItem(WICKET_ALERTS_KEY) === 'true' && Notification.permission === 'granted';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!supported) return;
    setPermission(Notification.permission);
  }, [supported]);

  const toggle = useCallback(async (): Promise<{ ok: boolean; reason?: string }> => {
    if (!supported) {
      return { ok: false, reason: 'Browser notifications are not supported on this device.' };
    }

    if (enabled) {
      setEnabled(false);
      try {
        localStorage.setItem(WICKET_ALERTS_KEY, 'false');
      } catch {
        // ignore storage errors
      }
      return { ok: true };
    }

    let currentPermission = Notification.permission;
    if (currentPermission === 'default') {
      try {
        currentPermission = await Notification.requestPermission();
      } catch {
        return { ok: false, reason: 'Could not request notification permission.' };
      }
      setPermission(currentPermission);
    }

    if (currentPermission !== 'granted') {
      setEnabled(false);
      try {
        localStorage.setItem(WICKET_ALERTS_KEY, 'false');
      } catch {
        // ignore storage errors
      }
      return {
        ok: false,
        reason: 'Notifications are blocked in browser settings. Enable them to receive wicket alerts.',
      };
    }

    setEnabled(true);
    try {
      localStorage.setItem(WICKET_ALERTS_KEY, 'true');
    } catch {
      // ignore storage errors
    }
    return { ok: true };
  }, [enabled, supported]);

  const notifyWicket = useCallback(
    async (payload: WicketAlertPayload) => {
      if (!supported || !enabled || Notification.permission !== 'granted') return;

      const title = `WICKET! ${payload.dismissedBatter} departs (${payload.score})`;
      const options: NotificationOptions = {
        body: `${payload.overs} ov · ${payload.commentary}`,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: `krikbuzz-wicket-${payload.matchId}-${payload.seq}`,
      };

      try {
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg && 'showNotification' in reg) {
            await reg.showNotification(title, options);
            return;
          }
        }
        new Notification(title, options);
      } catch {
        // Fall back silently to in-app toast banner already shown by App.tsx
      }
    },
    [enabled, supported]
  );

  return {
    supported,
    permission,
    enabled,
    toggle,
    notifyWicket,
  };
}

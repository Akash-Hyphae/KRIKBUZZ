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

      const isDemo = payload.matchId === 'demo';
      const title = isDemo
        ? `Demo Arena — Simulated Wicket: ${payload.dismissedBatter} departs (${payload.score})`
        : `WICKET! ${payload.dismissedBatter} departs (${payload.score})`;
      const options: NotificationOptions = {
        body: `${isDemo ? 'Simulated · ' : ''}${payload.overs} ov · ${payload.commentary}`,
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

export interface PushPrefsState {
  wickets: boolean;
  matchStart: boolean;
  inningsComplete: boolean;
  matchResult: boolean;
}

export interface WebPushSubscriptionState {
  supported: boolean;
  configured: boolean;
  permission: NotificationPermission;
  subscribed: boolean;
  loading: boolean;
  error: string | null;
  followedMatches: string[];
  isDemoEnabled: boolean;
  preferences: PushPrefsState;
  reason?: string;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

const DEFAULT_PREFS: PushPrefsState = {
  wickets: true,
  matchStart: false,
  inningsComplete: false,
  matchResult: false,
};

export function useWebPush(authToken?: string | null) {
  const supported =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  const [configured, setConfigured] = useState(false);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [reason, setReason] = useState<string | undefined>(undefined);
  const [permission, setPermission] = useState<NotificationPermission>(
    supported ? Notification.permission : 'denied'
  );
  const [subscribed, setSubscribed] = useState(false);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [followedMatches, setFollowedMatches] = useState<string[]>([]);
  const [isDemoEnabled, setIsDemoEnabled] = useState(false);
  const [preferences, setPreferences] = useState<PushPrefsState>(DEFAULT_PREFS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const syncFromServer = useCallback(async () => {
    try {
      const cfgResp = await fetch('/api/push/vapid-public-key');
      if (!cfgResp.ok) return;
      const cfg = (await cfgResp.json()) as {
        configured: boolean;
        publicKey: string | null;
        reason?: string;
      };
      setConfigured(Boolean(cfg.configured && cfg.publicKey));
      setPublicKey(cfg.publicKey || null);
      setReason(cfg.reason);

      if (!supported) return;
      setPermission(Notification.permission);
      const reg = await navigator.serviceWorker.getRegistration();
      const existingSub = reg ? await reg.pushManager.getSubscription() : null;
      if (!existingSub) {
        setSubscribed(false);
        setEndpoint(null);
        return;
      }

      setEndpoint(existingSub.endpoint);
      const statusResp = await fetch(
        `/api/push/status?endpoint=${encodeURIComponent(existingSub.endpoint)}`
      );
      if (statusResp.ok) {
        const st = (await statusResp.json()) as {
          subscribed: boolean;
          subscription: {
            followedMatches: string[];
            isDemoEnabled: boolean;
            preferences: PushPrefsState;
          } | null;
        };
        setSubscribed(Boolean(st.subscribed));
        if (st.subscription) {
          setFollowedMatches(st.subscription.followedMatches || []);
          setIsDemoEnabled(Boolean(st.subscription.isDemoEnabled));
          setPreferences({ ...DEFAULT_PREFS, ...(st.subscription.preferences || {}) });
        }
      }
    } catch {
      // Offline or unreachable — leave last known UI state without crashing
    }
  }, [supported]);

  useEffect(() => {
    void syncFromServer();
  }, [syncFromServer]);

  const subscribe = useCallback(
    async (opts?: { followMatchId?: string; isDemoEnabled?: boolean }) => {
      setError(null);
      if (!supported) {
        setError('Background Web Push is not supported in this browser.');
        return false;
      }
      if (!configured || !publicKey) {
        setError(
          reason ||
            'Server Web Push VAPID keys are not configured yet (set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY).'
        );
        return false;
      }

      setLoading(true);
      try {
        let perm = Notification.permission;
        if (perm === 'default') {
          perm = await Notification.requestPermission();
        }
        setPermission(perm);
        if (perm !== 'granted') {
          setError('Notification permission denied in browser settings.');
          return false;
        }

        const reg = await navigator.serviceWorker.ready;
        let sub = await reg.pushManager.getSubscription();
        if (!sub) {
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey),
          });
        }

        const json = sub.toJSON();
        if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
          throw new Error('Browser returned an incomplete push subscription.');
        }

        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (authToken) headers.Authorization = `Bearer ${authToken}`;

        const resp = await fetch('/api/push/subscribe', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            subscription: {
              endpoint: json.endpoint,
              keys: {
                p256dh: json.keys.p256dh,
                auth: json.keys.auth,
              },
            },
            followedMatches: opts?.followMatchId ? [opts.followMatchId] : [],
            isDemoEnabled: opts?.isDemoEnabled === true ? true : false,
            preferences: DEFAULT_PREFS,
          }),
        });

        if (!resp.ok) {
          const errData = (await resp.json().catch(() => ({}))) as { error?: { message?: string } };
          throw new Error(errData.error?.message || 'Could not register push subscription.');
        }

        const data = (await resp.json()) as {
          subscription: {
            followedMatches: string[];
            isDemoEnabled: boolean;
            preferences: PushPrefsState;
          };
        };
        setEndpoint(json.endpoint);
        setSubscribed(true);
        setFollowedMatches(data.subscription.followedMatches || []);
        setIsDemoEnabled(Boolean(data.subscription.isDemoEnabled));
        setPreferences({ ...DEFAULT_PREFS, ...(data.subscription.preferences || {}) });
        return true;
      } catch (err) {
        setError((err as Error).message || 'Failed to enable background push notifications.');
        return false;
      } finally {
        setLoading(false);
      }
    },
    [supported, configured, publicKey, reason, authToken]
  );

  const unsubscribe = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      if (supported) {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        const ep = sub?.endpoint || endpoint;
        if (sub) {
          await sub.unsubscribe().catch(() => undefined);
        }
        if (ep) {
          await fetch('/api/push/unsubscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: ep }),
          }).catch(() => undefined);
        }
      }
      setSubscribed(false);
      setEndpoint(null);
      setFollowedMatches([]);
      setIsDemoEnabled(false);
    } catch (err) {
      setError((err as Error).message || 'Failed to unsubscribe from push notifications.');
    } finally {
      setLoading(false);
    }
  }, [supported, endpoint]);

  const updatePrefs = useCallback(
    async (patch: {
      followMatchId?: string;
      unfollowMatchId?: string;
      isDemoEnabled?: boolean;
      preferences?: Partial<PushPrefsState>;
    }) => {
      if (!endpoint) {
        setError('Enable background notifications first to save preferences.');
        return false;
      }
      setError(null);
      setLoading(true);
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (authToken) headers.Authorization = `Bearer ${authToken}`;
        const resp = await fetch('/api/push/preferences', {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ endpoint, ...patch }),
        });
        if (!resp.ok) {
          const errData = (await resp.json().catch(() => ({}))) as { error?: { message?: string } };
          throw new Error(errData.error?.message || 'Could not update notification preferences.');
        }
        const data = (await resp.json()) as {
          subscription: {
            followedMatches: string[];
            isDemoEnabled: boolean;
            preferences: PushPrefsState;
          };
        };
        setFollowedMatches(data.subscription.followedMatches || []);
        setIsDemoEnabled(Boolean(data.subscription.isDemoEnabled));
        setPreferences({ ...DEFAULT_PREFS, ...(data.subscription.preferences || {}) });
        return true;
      } catch (err) {
        setError((err as Error).message || 'Could not update preferences.');
        return false;
      } finally {
        setLoading(false);
      }
    },
    [endpoint, authToken]
  );

  return {
    supported,
    configured,
    permission,
    subscribed,
    loading,
    error,
    reason,
    followedMatches,
    isDemoEnabled,
    preferences,
    subscribe,
    unsubscribe,
    updatePrefs,
    refresh: syncFromServer,
  };
}

import { api } from './api.js';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

export function isPushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export async function getCurrentPushStatus() {
  if (!isPushSupported()) return { supported: false, enabled: false, subscribed: false };
  try {
    const keyInfo = await api.getVapidKey();
    if (!keyInfo.enabled || !keyInfo.publicKey) {
      return { supported: true, enabled: false, subscribed: false };
    }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return {
      supported: true,
      enabled: true,
      subscribed: Boolean(sub),
      publicKey: keyInfo.publicKey,
    };
  } catch {
    return { supported: true, enabled: false, subscribed: false };
  }
}

export async function togglePushSubscription(token) {
  if (!isPushSupported()) {
    throw new Error('Push notifications are not supported in this browser.');
  }

  const keyInfo = await api.getVapidKey();
  if (!keyInfo.enabled || !keyInfo.publicKey) {
    throw new Error('Push alerts are not configured on this server yet (VAPID keys missing).');
  }

  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();

  if (existing) {
    const endpoint = existing.endpoint;
    await existing.unsubscribe();
    await api.unsubscribePush(endpoint, token).catch(() => {});
    return { subscribed: false };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Notification permission was denied.');
  }

  const subscription = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(keyInfo.publicKey),
  });

  await api.subscribePush(subscription.toJSON(), token);
  return { subscribed: true };
}

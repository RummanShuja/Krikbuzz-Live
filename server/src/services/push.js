import webpush from 'web-push';
import { env } from '../config/env.js';
import { PushSubscription } from '../models/PushSubscription.js';

let pushConfigured = false;

export function initWebPush() {
  if (!env.vapidPublicKey || !env.vapidPrivateKey) {
    pushConfigured = false;
    return false;
  }

  try {
    webpush.setVapidDetails(env.vapidSubject, env.vapidPublicKey, env.vapidPrivateKey);
    pushConfigured = true;
    console.log('[push] Web Push VAPID configured.');
    return true;
  } catch (err) {
    pushConfigured = false;
    console.warn(`[push] Invalid VAPID configuration; push disabled (${err.message}).`);
    return false;
  }
}

export function isPushEnabled() {
  return pushConfigured;
}

export function getVapidPublicKey() {
  return pushConfigured ? env.vapidPublicKey : '';
}

export async function sendWicketNotification({ matchId, title, body, score, seq }) {
  if (!pushConfigured) return { sent: 0, pruned: 0 };

  try {
    const subs = await PushSubscription.find({
      $or: [{ matchId }, { matchId: { $exists: false } }, { matchId: null }],
    }).lean();
    if (subs.length === 0) return { sent: 0, pruned: 0 };

    const payload = JSON.stringify({
      title,
      body,
      tag: `wicket-${matchId}-${seq}`,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      data: {
        matchId,
        seq,
        score,
        url: `/?match=${encodeURIComponent(matchId)}`,
      },
    });

    const expiredIds = [];
    let sent = 0;

    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: sub.keys,
            },
            payload,
            { TTL: 60 }
          );
          sent += 1;
        } catch (err) {
          if (err?.statusCode === 404 || err?.statusCode === 410) {
            expiredIds.push(sub._id);
          }
        }
      })
    );

    if (expiredIds.length > 0) {
      await PushSubscription.deleteMany({ _id: { $in: expiredIds } });
    }

    return { sent, pruned: expiredIds.length };
  } catch (err) {
    console.warn('[push] Failed to dispatch wicket notifications:', err.message);
    return { sent: 0, pruned: 0 };
  }
}

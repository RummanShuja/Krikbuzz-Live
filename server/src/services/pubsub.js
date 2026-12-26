import { EventEmitter } from 'node:events';
import { getRedisClients } from '../config/redis.js';

const CHANNEL_PREFIX = 'krikbuzz:match:';
const localBus = new EventEmitter();
localBus.setMaxListeners(500);

const subscribedChannels = new Set();
let attachedSubClient = null;

function channelFor(matchId) {
  return `${CHANNEL_PREFIX}${matchId}`;
}

function attachRedisListener(sub) {
  if (attachedSubClient === sub) return;
  attachedSubClient = sub;
  subscribedChannels.clear();

  sub.on('message', (channel, raw) => {
    if (!channel.startsWith(CHANNEL_PREFIX)) return;
    const matchId = channel.slice(CHANNEL_PREFIX.length);
    try {
      const payload = JSON.parse(raw);
      localBus.emit(matchId, payload);
    } catch {
      // Ignore malformed pub/sub frames
    }
  });
}

async function ensureRedisChannel(matchId) {
  const { sub, ready } = getRedisClients();
  if (!ready || !sub) return false;

  attachRedisListener(sub);
  const channel = channelFor(matchId);
  if (subscribedChannels.has(channel)) return true;

  try {
    await sub.subscribe(channel);
    subscribedChannels.add(channel);
    return true;
  } catch {
    return false;
  }
}

export async function publishMatchEvent(matchId, payload) {
  const { pub, ready } = getRedisClients();
  if (ready && pub) {
    await ensureRedisChannel(matchId);
    try {
      await pub.publish(channelFor(matchId), JSON.stringify(payload));
      return;
    } catch {
      // Fallback to local emitter if Redis publish fails mid-flight
    }
  }
  localBus.emit(matchId, payload);
}

export async function subscribeMatchEvents(matchId, handler) {
  localBus.on(matchId, handler);
  await ensureRedisChannel(matchId);

  return () => {
    localBus.off(matchId, handler);
  };
}

export function getLocalListenerCount(matchId) {
  return localBus.listenerCount(matchId);
}

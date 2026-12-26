import http from 'node:http';
import bcrypt from 'bcryptjs';
import { env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { closeRedis, initRedis } from './config/redis.js';
import { User } from './models/User.js';
import { Match } from './models/Match.js';
import { Ball } from './models/Ball.js';
import { Prediction } from './models/Prediction.js';
import { PushSubscription } from './models/PushSubscription.js';
import { ChatMessage } from './models/ChatMessage.js';
import { initWebPush } from './services/push.js';
import {
  advanceBall,
  ensureDemoMatch,
  startSimulatorLoop,
  stopSimulatorLoop,
} from './services/simulator.js';
import { attachWebSocketServer } from './ws/server.js';
import { createApp } from './app.js';

async function seedAdminUser() {
  if (!env.adminEmail || !env.adminPassword) {
    console.warn('[auth] ADMIN_PASSWORD not set; skipping admin account seeding.');
    return;
  }
  if (env.adminPassword.length < 8) {
    console.warn('[auth] ADMIN_PASSWORD is shorter than 8 characters; please use a stronger password.');
  }

  const existing = await User.findOne({ email: env.adminEmail });
  if (existing) {
    if (existing.role !== 'admin') {
      existing.role = 'admin';
      await existing.save();
    }
    return;
  }

  const passwordHash = await bcrypt.hash(env.adminPassword, 10);
  try {
    await User.create({
      email: env.adminEmail,
      passwordHash,
      name: 'Krikbuzz Admin',
      role: 'admin',
    });
    console.log(`[auth] Seeded default admin user (${env.adminEmail}).`);
  } catch (err) {
    if (err?.code === 11000) return; // Created concurrently by another instance
    throw err;
  }
}

async function ensureIndexes() {
  await Promise.all([
    User.createIndexes(),
    Match.createIndexes(),
    Ball.createIndexes(),
    Prediction.createIndexes(),
    ChatMessage.createIndexes(),
    PushSubscription.createIndexes(),
  ]);
}

async function start() {
  await connectDB();
  await ensureIndexes();
  await seedAdminUser();
  await initRedis();
  initWebPush();

  const demoMatch = await ensureDemoMatch();
  // Seed first ball immediately if demo match is brand new so scoreboards look alive right away
  if (env.simulatorEnabled && demoMatch.lastSeq === 0) {
    void advanceBall('demo', { fromAutoTimer: false }).catch(() => {});
  }

  const app = createApp();
  const server = http.createServer(app);
  const wss = attachWebSocketServer(server);

  server.listen(env.port, () => {
    console.log(
      `[server] Krikbuzz Live API + WS (${env.instanceId}) listening on http://localhost:${env.port}`
    );
    if (env.simulatorEnabled) {
      startSimulatorLoop();
    } else {
      console.log('[simulator] Disabled on this instance (SIMULATOR_ENABLED=false).');
    }
  });

  const shutdown = async (signal) => {
    console.log(`[server] Received ${signal}, shutting down gracefully...`);
    stopSimulatorLoop();
    wss.close();
    server.close(async () => {
      await closeRedis();
      await disconnectDB();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 8000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});

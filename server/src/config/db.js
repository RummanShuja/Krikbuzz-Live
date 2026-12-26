import mongoose from 'mongoose';
import { env } from './env.js';

export async function connectDB() {
  if (!env.mongoUri) {
    throw new Error('MONGODB_URI is required to start the server.');
  }

  mongoose.set('strictQuery', true);

  await mongoose.connect(env.mongoUri, {
    maxPoolSize: 15,
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000,
  });

  console.log(`[db] Connected to MongoDB (${mongoose.connection.name})`);
}

export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

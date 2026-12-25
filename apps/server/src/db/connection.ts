import mongoose from 'mongoose';

export type DatabaseReadyState = 'disconnected' | 'connected' | 'connecting' | 'disconnecting';

export interface DatabaseHealth {
  readonly connected: boolean;
  readonly state: DatabaseReadyState;
}

const STATE_NAMES: Readonly<Record<number, DatabaseReadyState>> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

export async function connectDatabase(mongoUri: string): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }
  return mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 5000,
    maxPoolSize: 10,
  });
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export async function getDatabaseHealth(): Promise<DatabaseHealth> {
  const readyState = mongoose.connection.readyState;
  const state = STATE_NAMES[readyState] ?? 'disconnected';
  if (readyState !== 1 || !mongoose.connection.db) {
    return { connected: false, state };
  }

  try {
    await mongoose.connection.db.admin().ping();
    return { connected: true, state: 'connected' };
  } catch {
    return { connected: false, state: 'disconnected' };
  }
}

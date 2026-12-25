import { MongoClient } from 'mongodb';
import { env } from './env.js';
import { configureDns } from './dns.js';

let client;
let db;
let connectPromise;

export async function connectDB() {
  if (db) return db;
  if (connectPromise) return connectPromise;

  connectPromise = (async () => {
    configureDns();
    client = new MongoClient(env.MONGODB_URI);
    await client.connect();
    db = client.db(env.DB_NAME);
    return db;
  })();

  try {
    return await connectPromise;
  } catch (err) {
    connectPromise = null;
    throw err;
  }
}

export function getDB() {
  if (!db) {
    throw new Error('Database not connected. Call connectDB() first.');
  }
  return db;
}

export function getClient() {
  if (!client) {
    throw new Error('MongoClient not initialized. Call connectDB() first.');
  }
  return client;
}

export function getCollection(name) {
  return getDB().collection(name);
}

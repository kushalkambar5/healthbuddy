import 'dotenv/config';
import { Client } from 'pg';

const rawUrl = process.env.DATABASE_URL;
if (!rawUrl) {
  throw new Error('DATABASE_URL is not set');
}

const url = new URL(rawUrl);
const dbName = url.pathname.slice(1);
if (!/^[a-zA-Z0-9_-]+$/.test(dbName)) {
  throw new Error(`Refusing to create database with unsafe name: ${dbName}`);
}

url.pathname = '/postgres';
const client = new Client({ connectionString: url.toString() });

await client.connect();

try {
  const { rowCount } = await client.query(
    'SELECT 1 FROM pg_database WHERE datname = $1',
    [dbName],
  );

  if (rowCount === 0) {
    await client.query(`CREATE DATABASE "${dbName}"`);
    console.log(`created ${dbName}`);
  } else {
    console.log(`${dbName} already exists`);
  }
} finally {
  await client.end();
}

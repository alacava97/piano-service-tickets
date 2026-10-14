import fs from 'node:fs/promises';
import path from 'node:path';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import {
  getFirestore,
  Timestamp,
  GeoPoint,
} from 'firebase-admin/firestore';

/**
 * Import a JSON backup produced by scripts/exportFirestore.js.
 *
 * Safety:
 * - Defaults to dry-run; pass --confirm to write.
 * - Existing documents at matching paths are overwritten.
 * - If source and target project IDs differ, pass --allow-project-mismatch.
 *
 * Usage:
 *   npm run firestore:import
 *   npm run firestore:import -- --confirm
 *   npm run firestore:import -- --file ./firestore-backup.json --confirm
 */

function readEnvFile(filePath) {
  return import('node:fs').then(({ default: fsSync }) => {
    if (!fsSync.existsSync(filePath)) return {};
    return Object.fromEntries(
      fsSync.readFileSync(filePath, 'utf8')
        .split(/\r?\n/)
        .filter((line) => line.trim() && !line.trim().startsWith('#') && line.includes('='))
        .map((line) => {
          const index = line.indexOf('=');
          const key = line.slice(0, index).trim();
          const value = line.slice(index + 1).trim()
            .replace(/^"(.*)"$/, '$1')
            .replace(/^'(.*)'$/, '$1');
          return [key, value];
        }),
    );
  });
}

function argValue(flag, fallback) {
  const index = process.argv.indexOf(flag);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const confirmed = process.argv.includes('--confirm');
const allowProjectMismatch = process.argv.includes('--allow-project-mismatch');
const backupPath = path.resolve(argValue('--file', 'firestore-backup.json'));
const env = { ...(await readEnvFile('.env')), ...process.env };
const projectId = env.VITE_FIREBASE_PROJECT_ID;

if (!projectId) {
  console.error('Missing VITE_FIREBASE_PROJECT_ID. Configure the app Firebase settings in .env.');
  process.exit(1);
}

let backup;
try {
  backup = JSON.parse(await fs.readFile(backupPath, 'utf8'));
} catch (error) {
  console.error(`Could not read valid backup JSON at ${backupPath}: ${error.message}`);
  process.exit(1);
}

if (!backup || typeof backup.collections !== 'object' || !backup.collections) {
  console.error('Invalid backup format: expected a top-level "collections" object.');
  process.exit(1);
}

if (backup.projectId && backup.projectId !== projectId && !allowProjectMismatch) {
  console.error(
    `Backup source project is "${backup.projectId}", but the app targets "${projectId}".\n` +
    'If this cross-project import is intentional, rerun with --allow-project-mismatch.',
  );
  process.exit(1);
}

initializeApp({
  credential: applicationDefault(),
  projectId,
});

const db = getFirestore();

function restoreValue(value) {
  if (Array.isArray(value)) return value.map(restoreValue);
  if (!value || typeof value !== 'object') return value;

  switch (value._type) {
    case 'timestamp':
      if (Number.isInteger(value.seconds) && Number.isInteger(value.nanoseconds)) {
        return new Timestamp(value.seconds, value.nanoseconds);
      }
      // Compatibility with earlier exports that stored an ISO timestamp.
      if (typeof value.value === 'string') return Timestamp.fromDate(new Date(value.value));
      throw new Error('Invalid timestamp value in backup.');
    case 'geopoint':
      return new GeoPoint(value.latitude, value.longitude);
    case 'reference':
      if (typeof value.path !== 'string' || !value.path) {
        throw new Error('Invalid document reference in backup.');
      }
      return db.doc(value.path);
    case 'bytes':
      return Buffer.from(value.base64, 'base64');
    default:
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, restoreValue(item)]),
      );
  }
}

function countDocuments(collections) {
  let count = 0;
  for (const docs of Object.values(collections)) {
    if (!Array.isArray(docs)) throw new Error('Invalid collection data: expected an array of documents.');
    for (const item of docs) {
      count += 1;
      if (item.subcollections) count += countDocuments(item.subcollections);
    }
  }
  return count;
}

async function main() {
  const collectionEntries = Object.entries(backup.collections);
  const totalDocuments = countDocuments(backup.collections);

  console.log(`Backup file: ${backupPath}`);
  console.log(`Target Firestore project: ${projectId}`);
  console.log(`Root collections: ${collectionEntries.length}`);
  console.log(`Documents including subcollections: ${totalDocuments}`);

  if (!confirmed) {
    console.log('\nDry run only. No data was written.');
    console.log('Review the target project, then run with --confirm to import.');
    return;
  }

  const writer = db.bulkWriter();
  let written = 0;
  let failed = 0;

  writer.onWriteError((error) => {
    if (error.failedAttempts < 3) return true;
    failed += 1;
    console.error(`Write failed at ${error.documentRef.path}: ${error.message}`);
    return false;
  });

  async function queueCollection(collectionPath, documents) {
    if (!Array.isArray(documents)) {
      throw new Error(`Invalid document list for collection "${collectionPath}".`);
    }

    for (const item of documents) {
      if (!item || typeof item.id !== 'string' || !item.id || !item.data || typeof item.data !== 'object') {
        throw new Error(`Invalid document entry in collection "${collectionPath}".`);
      }

      const documentPath = `${collectionPath}/${item.id}`;
      writer.set(db.doc(documentPath), restoreValue(item.data));
      written += 1;

      for (const [subcollectionId, subdocuments] of Object.entries(item.subcollections ?? {})) {
        await queueCollection(`${documentPath}/${subcollectionId}`, subdocuments);
      }
    }
  }

  try {
    for (const [collectionId, documents] of collectionEntries) {
      console.log(`Queueing collection: ${collectionId}`);
      await queueCollection(collectionId, documents);
    }

    await writer.close();
  } catch (error) {
    await writer.close();
    throw error;
  }

  console.log(`\nImport finished. Documents queued: ${written}. Failed writes: ${failed}.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error('Firestore import failed:', error?.code ?? '', error?.message ?? error);
  process.exitCode = 1;
});

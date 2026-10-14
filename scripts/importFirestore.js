import fs from 'node:fs/promises';
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp, GeoPoint } from 'firebase-admin/firestore';

const MAX_RETRIES = 5;

function readEnvFile(filePath) {
  if (!existsSync(filePath)) return {};
  return Object.fromEntries(
    readFileSync(filePath, 'utf8')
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
}

function argValue(flag, fallback) {
  const index = process.argv.indexOf(flag);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const confirmed = process.argv.includes('--confirm');
const skipExisting = process.argv.includes('--skip-existing');
const replaceDatabase = process.argv.includes('--replace');
const allowProjectMismatch = process.argv.includes('--allow-project-mismatch');
const backupPath = path.resolve(argValue('--file', 'firestore-backup.json'));
const env = { ...readEnvFile('.env'), ...process.env };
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

const portableFormat = backup?.format === 'firestore-portable-json' && Array.isArray(backup.documents);
const collectionFormat = backup?.collections && typeof backup.collections === 'object' && !Array.isArray(backup.collections);

if (!backup || (!portableFormat && !collectionFormat)) {
  console.error('Invalid backup format: expected a "collections" object or firestore-portable-json "documents" array.');
  process.exit(1);
}

const sourceProjectId = backup.projectId ?? backup.sourceProjectId;
if (sourceProjectId && sourceProjectId !== projectId && !allowProjectMismatch) {
  console.error(
    `Backup source project is "${sourceProjectId}", but the app targets "${projectId}".\\n` +
    'If this cross-project import is intentional, rerun with --allow-project-mismatch.',
  );
  process.exit(1);
}

function restoreValue(value, db) {
  if (Array.isArray(value)) return value.map((item) => restoreValue(item, db));
  if (!value || typeof value !== 'object') return value;

  const type = value._type ?? value.__type;
  switch (type) {
    case 'timestamp':
      if (Number.isInteger(value.seconds) && Number.isInteger(value.nanoseconds)) {
        return new Timestamp(value.seconds, value.nanoseconds);
      }
      if (typeof value.value === 'string' && !Number.isNaN(Date.parse(value.value))) {
        return Timestamp.fromDate(new Date(value.value));
      }
      throw new Error('Invalid timestamp value in backup.');
    case 'geopoint':
      if (!Number.isFinite(value.latitude) || !Number.isFinite(value.longitude)) {
        throw new Error('Invalid geopoint value in backup.');
      }
      return new GeoPoint(value.latitude, value.longitude);
    case 'reference':
      if (typeof value.path !== 'string' || !value.path) {
        throw new Error('Invalid document reference in backup.');
      }
      return db.doc(value.path);
    case 'bytes':
      if (typeof value.base64 !== 'string') throw new Error('Invalid bytes value in backup.');
      return Buffer.from(value.base64, 'base64');
    case 'date':
      if (typeof (value.iso ?? value.value) !== 'string' || Number.isNaN(Date.parse(value.iso ?? value.value))) {
        throw new Error('Invalid date value in backup.');
      }
      return new Date(value.iso ?? value.value);
    default:
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, restoreValue(item, db)]),
      );
  }
}

function validateCollectionTree(collections, parentPath = '') {
  if (!collections || typeof collections !== 'object' || Array.isArray(collections)) {
    throw new Error(`Invalid collection tree at "${parentPath || '(root)'}".`);
  }

  let count = 0;
  for (const [collectionId, documents] of Object.entries(collections)) {
    if (!collectionId || collectionId.includes('/')) {
      throw new Error(`Invalid collection ID "${collectionId}" at "${parentPath || '(root)'}".`);
    }
    if (!Array.isArray(documents)) {
      throw new Error(`Expected an array of documents for collection "${collectionId}".`);
    }
    for (const item of documents) {
      if (!item || typeof item.id !== 'string' || !item.id || item.id.includes('/') ||
          !item.data || typeof item.data !== 'object' || Array.isArray(item.data)) {
        throw new Error(`Invalid document entry in collection "${collectionId}".`);
      }
      count += 1;
      if (item.subcollections !== undefined) {
        count += validateCollectionTree(item.subcollections, `${parentPath}/${collectionId}/${item.id}`);
      }
    }
  }
  return count;
}

initializeApp({ credential: applicationDefault(), projectId });
const db = getFirestore();

async function main() {
  let totalDocuments;
  if (portableFormat) {
    for (const item of backup.documents) {
      if (!item || typeof item.path !== 'string' || !item.path || item.path.startsWith('/') ||
          item.path.endsWith('/') || item.path.split('/').length % 2 !== 0 ||
          !item.data || typeof item.data !== 'object' || Array.isArray(item.data)) {
        throw new Error('Invalid document entry in portable backup; expected a document path and data object.');
      }
    }
    totalDocuments = backup.documents.length;
  } else {
    totalDocuments = validateCollectionTree(backup.collections);
  }

  console.log(`Backup file: ${backupPath}`);
  console.log(`Source project: ${sourceProjectId ?? '(not recorded)'}`);
  console.log(`Target Firestore project: ${projectId}`);
  console.log(`Documents including subcollections: ${totalDocuments}`);
  console.log(`Mode: ${confirmed ? (replaceDatabase ? 'REPLACE destination database, then import backup' : (skipExisting ? 'import, skipping existing docs' : 'import, overwrite matching docs')) : 'dry run'}`);
  if (replaceDatabase && !confirmed) {
    console.log('Replace mode selected: dry run only. No data was deleted or written.');
  }
  if (replaceDatabase && skipExisting) {
    throw new Error('Do not combine --replace with --skip-existing; replacement mode must reproduce the backup contents.');
  }

  if (!confirmed) {
    console.log('\nDry run only. No data was written.');
    console.log('Use --confirm to import. Use --confirm --replace to delete all existing top-level collections (including nested subcollections) before importing the backup exactly.');
    return;
  }

  if (replaceDatabase) {
    console.warn('REPLACEMENT MODE: deleting every existing top-level collection and its nested subcollections from the target database.');
    const collections = await db.listCollections();
    for (const collection of collections) {
      console.warn(`Deleting destination collection: ${collection.id}`);
      await db.recursiveDelete(collection);
    }
    console.log(`Deleted ${collections.length} top-level collection(s).`);
  }

  const writer = db.bulkWriter();
  let succeeded = 0;
  let skipped = 0;
  let failed = 0;

  writer.onWriteResult(() => {
    succeeded += 1;
  });

  writer.onWriteError((error) => {
    if (skipExisting && [6, '6', 'already-exists', 'ALREADY_EXISTS'].includes(error.code)) {
      skipped += 1;
      return false;
    }
    if (error.failedAttempts < MAX_RETRIES) {
      console.warn(`Retrying ${error.documentRef.path} (attempt ${error.failedAttempts + 1}/${MAX_RETRIES}): ${error.message}`);
      return true;
    }
    failed += 1;
    console.error(`Write permanently failed at ${error.documentRef.path} [${error.code}]: ${error.message}`);
    return false;
  });

  function queueCollection(collectionPath, documents) {
    for (const item of documents) {
      const documentPath = `${collectionPath}/${item.id}`;
      const ref = db.doc(documentPath);
      const data = restoreValue(item.data, db);

      if (skipExisting) writer.create(ref, data);
      else writer.set(ref, data);

      for (const [subcollectionId, subdocuments] of Object.entries(item.subcollections ?? {})) {
        queueCollection(`${documentPath}/${subcollectionId}`, subdocuments);
      }
    }
  }

  try {
    if (portableFormat) {
      for (const item of backup.documents) {
        const ref = db.doc(item.path);
        if (skipExisting) writer.create(ref, restoreValue(item.data, db));
        else writer.set(ref, restoreValue(item.data, db));
      }
    } else {
      for (const [collectionId, documents] of Object.entries(backup.collections)) {
        console.log(`Queueing collection: ${collectionId}`);
        queueCollection(collectionId, documents);
      }
    }
    await writer.close();
  } catch (error) {
    try { await writer.close(); } catch { /* Preserve the original error. */ }
    throw error;
  }

  console.log(`\nImport complete. Successful writes: ${succeeded}; skipped existing documents: ${skipped}; failed writes: ${failed}.`);
  if (failed > 0) {
    console.error('Some documents were not imported. Review the errors above and rerun after resolving them.');
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('Firestore import failed:', error?.code ?? '', error?.message ?? error);
  process.exitCode = 1;
});

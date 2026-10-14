import { initializeApp, applicationDefault } from "firebase-admin/app";
import {
  getFirestore,
  Timestamp,
  GeoPoint,
  DocumentReference,
} from "firebase-admin/firestore";
import { writeFile } from "node:fs/promises";

const PROJECT_ID = "piano-service-ticketing";
const OUTPUT_FILE = "firestore-backup.json";

initializeApp({
  credential: applicationDefault(),
  projectId: PROJECT_ID,
});

const db = getFirestore();

function serialize(value) {
  if (value instanceof Timestamp) {
    return {
      _type: "timestamp",
      seconds: value.seconds,
      nanoseconds: value.nanoseconds,
    };
  }

  if (value instanceof GeoPoint) {
    return {
      _type: "geopoint",
      latitude: value.latitude,
      longitude: value.longitude,
    };
  }

  if (value instanceof DocumentReference) {
    return {
      _type: "reference",
      path: value.path,
    };
  }

  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return {
      _type: "bytes",
      base64: Buffer.from(value).toString("base64"),
    };
  }

  if (Array.isArray(value)) {
    return value.map(serialize);
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, serialize(item)])
    );
  }

  return value;
}

async function exportCollection(collectionRef) {
  const snapshot = await collectionRef.get();
  const documents = [];

  for (const doc of snapshot.docs) {
    console.log(`  Exporting: ${doc.ref.path}`);

    const subcollections = {};

    for (const subcollection of await doc.ref.listCollections()) {
      subcollections[subcollection.id] =
        await exportCollection(subcollection);
    }

    documents.push({
      id: doc.id,
      data: serialize(doc.data()),
      subcollections,
    });
  }

  return documents;
}

async function main() {
  console.log(`Connecting to Firestore project: ${PROJECT_ID}`);

  const backup = {
    projectId: PROJECT_ID,
    exportedAt: new Date().toISOString(),
    collections: {},
  };

  const collections = await db.listCollections();

  if (collections.length === 0) {
    console.log("No root collections were found.");
  }

  for (const collection of collections) {
    console.log(`Exporting collection: ${collection.id}`);

    backup.collections[collection.id] =
      await exportCollection(collection);
  }

  await writeFile(
    OUTPUT_FILE,
    JSON.stringify(backup, null, 2),
    "utf8"
  );

  console.log(`\nExport complete: ${OUTPUT_FILE}`);
  console.log(`Root collections exported: ${collections.length}`);
}

main().catch((error) => {
  console.error("Firestore export failed:", error);
  process.exitCode = 1;
});
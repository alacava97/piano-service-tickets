import { initializeApp, applicationDefault } from "firebase-admin/app";
import { getFirestore, Timestamp, GeoPoint, DocumentReference } from "firebase-admin/firestore";
import { writeFile } from "node:fs/promises";
import path from "node:path";

const projectId = process.argv[2];
const outputPath = process.argv[3] ?? `firestore-export-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;

if (!projectId) {
  console.error("Usage: node scripts/exportFirestoreLocal.js PROJECT_ID [output-file.json]");
  process.exit(2);
}

const app = initializeApp({ credential: applicationDefault(), projectId }, `export-${projectId}`);
const db = getFirestore(app);

function encode(value) {
  if (value instanceof Timestamp) return { __type: "timestamp", seconds: value.seconds, nanoseconds: value.nanoseconds };
  if (value instanceof GeoPoint) return { __type: "geopoint", latitude: value.latitude, longitude: value.longitude };
  if (value instanceof DocumentReference) return { __type: "reference", path: value.path };
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return { __type: "bytes", base64: Buffer.from(value).toString("base64") };
  if (value instanceof Date) return { __type: "date", iso: value.toISOString() };
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, encode(child)]));
  }
  return value;
}

async function exportCollection(collectionRef, records) {
  const snapshot = await collectionRef.get();
  for (const document of snapshot.docs) {
    records.push({ path: document.ref.path, data: encode(document.data()) });
    const subcollections = await document.ref.listCollections();
    for (const subcollection of subcollections) {
      await exportCollection(subcollection, records);
    }
  }
}

try {
  console.log(`Exporting all documents from project ${projectId}...`);
  const records = [];
  const rootCollections = await db.listCollections();
  for (const collection of rootCollections) {
    await exportCollection(collection, records);
  }

  const payload = {
    format: "firestore-portable-json",
    version: 1,
    sourceProjectId: projectId,
    exportedAt: new Date().toISOString(),
    documentCount: records.length,
    documents: records,
  };

  const resolvedOutput = path.resolve(outputPath);
  await writeFile(resolvedOutput, JSON.stringify(payload, null, 2), { encoding: "utf8", flag: "wx" });
  console.log(`Export complete: ${records.length} documents`);
  console.log(`Saved locally to: ${resolvedOutput}`);
  console.log("No Firestore data was changed.");
} catch (error) {
  console.error("Export failed:", error?.code ?? "", error?.message ?? error);
  process.exitCode = 1;
} finally {
  await app.delete();
}

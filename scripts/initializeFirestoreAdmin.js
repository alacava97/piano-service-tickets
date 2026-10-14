import { applicationDefault, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const projectId = process.env.GOOGLE_CLOUD_PROJECT;

if (!projectId || !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  throw new Error(
    "Set GOOGLE_CLOUD_PROJECT and GOOGLE_APPLICATION_CREDENTIALS first."
  );
}

initializeApp({
  credential: applicationDefault(),
  projectId,
});

const db = getFirestore();

try {
  await db.doc("settings/serviceRequests").set(
    { defaultDueDays: 7 },
    { merge: true }
  );

  console.log("Firestore Admin SDK write succeeded.");
} catch (error) {
  console.error("Firestore Admin SDK write failed:", error);
  process.exitCode = 1;
}
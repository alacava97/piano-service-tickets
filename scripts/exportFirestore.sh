#!/usr/bin/env bash
set -Eeuo pipefail

# Export the entire Firestore database using Google's native backup format.
# Native exports preserve Firestore types and subcollections and can be
# imported into another Firestore project with "gcloud firestore import".

SOURCE_PROJECT="${1:-}"
BUCKET="${2:-}"
PREFIX="${3:-firestore-backups/$(date -u +%Y%m%dT%H%M%SZ)}"

if [[ -z "$SOURCE_PROJECT" || -z "$BUCKET" ]]; then
  cat >&2 <<'USAGE'
Usage:
  bash scripts/exportFirestore.sh SOURCE_PROJECT gs://BUCKET [PREFIX]

Example:
  bash scripts/exportFirestore.sh piano-service-d09e8 gs://my-firestore-backups

PREFIX is optional and defaults to a timestamped folder under firestore-backups/.
The destination must be a Google Cloud Storage bucket, not a local directory.
USAGE
  exit 2
fi

if [[ "$BUCKET" != gs://* ]]; then
  echo "ERROR: BUCKET must start with gs:// (example: gs://my-firestore-backups)." >&2
  exit 2
fi

if ! command -v gcloud >/dev/null 2>&1; then
  echo "ERROR: Google Cloud CLI (gcloud) is not installed or not on PATH." >&2
  exit 1
fi

DESTINATION="${BUCKET%/}/${PREFIX#/}"
echo "Source Firestore project: $SOURCE_PROJECT"
echo "Export destination:       $DESTINATION"
echo
echo "This exports the full database. Ensure the selected bucket is private and"
echo "that your account has Firestore export and Cloud Storage permissions."
read -r -p "Start export? Type YES to continue: " CONFIRM
if [[ "$CONFIRM" != "YES" ]]; then
  echo "Cancelled."
  exit 0
fi

gcloud firestore export "$DESTINATION" --project="$SOURCE_PROJECT"

echo
echo "Export command completed."
echo "Backup location: $DESTINATION"
echo
echo "To import this backup into a DIFFERENT project, run:"
echo "  gcloud firestore import \"$DESTINATION\" --project=DESTINATION_PROJECT_ID"
echo
echo "Review the target project and backup location carefully before importing."

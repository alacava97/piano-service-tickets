# Repository Audit — Piano Service Tickets

**Scope:** Read-only review of the `main` branch source and configuration as of 2026-10-17. This is a source review, not a local runtime or production Firestore test.

## Overview

The project is a React 19 + Vite application using Firebase Authentication and Cloud Firestore. The main user workflows are implemented in page components under `src/pages`, reusable request/form components under `src/components`, and Firestore access modules under `src/services`.

## Findings

### 1. Repository hygiene: tracked operating-system metadata
- **Finding:** `.DS_Store` exists in the tracked `main` tree even though the project has a `.gitignore`.
- **Impact:** These machine-specific files can create noisy changes and merge conflicts.
- **Recommendation:** Remove the tracked file from Git (for example, `git rm --cached .DS_Store`, then commit) and keep the ignore rule. An ignore rule does not remove a file already tracked.

### 2. Backup file committed in the repository
- **Finding:** `firestore-backup.json` is tracked in the repository tree.
- **Impact:** A database export can contain operational or business data and may become stale. Anyone with repository access may be able to read it.
- **Recommendation:** Confirm that the file is intentionally versioned and contains no sensitive information. Prefer keeping production backups outside source control and using a controlled backup location. If the file should not be tracked, remove it from Git and ensure the ignore pattern covers it. Removing it from the current branch does not erase it from Git history.

### 3. User-facing documentation was minimal
- **Finding:** The existing README is very short and does not explain the day-to-day workflows.
- **Impact:** Staff may not know how requests, generated service types, time logging, due-date defaults, and locations work.
- **Recommendation:** Add the user guide at `docs/USER_GUIDE.md` and link it from the README.

### 4. Due-date behavior should be documented clearly
- **Finding:** Requests without an explicit due date can use the configured default interval; the Service Requests page computes an effective due date for older records when a submission date exists. When settings cannot be loaded, the UI falls back to 14 days.
- **Impact:** Users may interpret a displayed due date as a value explicitly entered on the request.
- **Recommendation:** Explain the default interval in Settings and in the user guide. If the UI later distinguishes an explicit due date from a calculated one, make that distinction visible.

### 5. Existing-request handling is intentional but easy to misinterpret
- **Finding:** A new Tuning request can be redirected to adding information to an existing active Tuning request for the same piano. Newly Unboxed, Newly Received, and Sold Piano have predefined generated request sets; matching active requests are updated with the added note/due-date information instead of creating duplicates.
- **Impact:** Users may expect a new ticket but instead update existing work.
- **Recommendation:** Document this behavior and retain clear messaging in the form.

### 6. Authorization is domain-restricted
- **Finding:** The login page enforces a verified Google account ending in `@msteinert.com`; Firestore access also depends on the configured Firebase rules and project setup.
- **Impact:** A valid Google account outside the allowed domain will not be able to use the app.
- **Recommendation:** Keep the client-side domain check and Firestore rules aligned. Do not treat the client check alone as a security boundary.

## Functional areas reviewed

- Login and navigation
- Piano search, creation, editing, and detail/history page
- Service request submission, existing-request behavior, request filtering and views
- Request edit, clear, reopen, delete, and time logging controls
- Technician management
- Location management and default due-date settings
- Package scripts and repository file tree

## Verification limits

- No production Firestore reads or writes were performed.
- No end-to-end browser session was run as part of this source review.
- This review does not claim that the deployed site and the current `main` branch are identical.
- The current `package.json` scripts should be checked before following any developer database import/export instructions; this document is not a database administration guide.

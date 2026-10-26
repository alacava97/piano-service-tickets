# Repository Audit — Piano Service Tickets

**Review date:** 2026-10-26  
**Branch reviewed:** `main`  
**Scope:** React/Vite client, Firestore access modules, request workflows, Apps Script bridge callers, repository scripts/configuration, documentation, and CSS. This is a source-level audit; no production Firestore data was read or changed.

## Summary

The recent Gazelle service-history work exposed a broader maintainability problem: similar service-request actions were implemented separately on the piano detail page and the main Service Requests page. Those implementations had drifted in piano resolution, tuning classification, error reporting, and notifications.

The audit made a set of low-risk cleanup changes and corrected several confirmed inconsistencies. Some architectural and verification items remain open; they are called out explicitly rather than described as fixed.

## Changes made during this audit

- Removed the redundant Firebase side-effect import from `src/main.jsx`; Firebase is initialized through the named `auth`/`db` imports.
- Removed the duplicate global stylesheet import from `src/App.jsx`; `src/main.jsx` is the single entry point for `src/styles.css`.
- Removed an unused `formatDate` helper from `src/pages/ServiceRequestPage.jsx`.
- Removed the unused `unwrapPianos` helper from `src/pages/GazellePianosPage.jsx`.
- Removed the duplicate `gazelleClientId` property from Gazelle piano normalization.
- Centralized the Apps Script endpoint in `src/constants/appsScript.js` and switched the three bridge callers to that shared constant.
- Updated Gazelle date normalization to recognize `calculatedLastService`, `eventLastService`, and `manualLastService`; next-service dates now prefer `nextServiceOverride` before calculated/fallback fields.
- Removed the unused default export from `src/firebase.js`.
- Removed the tracked `.DS_Store` macOS metadata file; the existing ignore rule now prevents it from being re-added.
- Removed `firestore:init:demo`: it passed `--demo` to a script that did not read that flag and performed the same operation as `firestore:init`.
- Updated `getTickets()` to resolve missing local piano records from `gazellePianosCache`, so Gazelle-linked requests can carry piano details into the main request list. The cache lookup supports prefixed and raw IDs and uses linked locations to label records.
- Updated the piano detail history filter to include legacy Gazelle requests whose `pianoId` was stored as a raw Gazelle ID rather than the newer `gazelle__`-prefixed ID.
- Updated the main Service Requests workflow to use configured service-type categories and tuning flags, pass those settings to request cards, report skipped Gazelle syncs, and send the existing clear-request notification from that page as well.

## Repository hygiene findings

- The tracked `.DS_Store` file was removed during this audit. The ignore rule remains in `.gitignore`.
- `firestore-backup.json` is still tracked even though `.gitignore` excludes backup files. The repository is private, but the backup may contain operational/customer data. I have not deleted it because it may be the restore source you previously needed; deleting the current copy also would not remove it from Git history.
- `.env.example` contains placeholders rather than populated values. The Apps Script deployment URL is public client configuration; application secrets must remain in Apps Script properties and must not be added to frontend source.

## Findings by priority

### High — Keep service-request actions consistent

**Files:** `src/pages/ServiceRequestPage.jsx`, `src/pages/ActiveRequestsPage.jsx`, `src/services/messaging.js`, `src/services/tickets.js`

The two pages still contain separate implementations of log-hours and clear-request orchestration. They differ in loading/progress messaging and local state updates. This is the main source of behavior drift.

**Recommendation:** Extract a shared request-action/service-history orchestration helper that handles the persisted work log, Gazelle piano resolution, service-type tuning classification, sync markers, and notifications. Keep page-specific UI state and messages in the pages. Do this with targeted tests so failures in Gazelle/email cannot undo a successful Firestore write.

### High — Make Gazelle history sync idempotent

**File:** `src/services/messaging.js`

The client creates a new request ID with `Date.now()` for each service-history sync. If Gazelle records the history but the response is lost or times out, a retry can be treated as a new operation. The Firestore sync marker is only written after the client receives confirmation.

**Recommendation:** Use a stable idempotency key per work-log batch and have the Apps Script bridge persist/recognize completed request IDs before writing another client-log entry. Verify the bridge's actual behavior before relying on client-side markers alone.

### High — Version and verify Firestore authorization rules

**Repository check:** A root `firestore.rules` file was not found at the expected path during this review.

The UI's verified-`@msteinert.com` sign-in check is not a security boundary. Firestore rules must independently enforce access.

**Recommendation:** Confirm the rules currently deployed in Firebase Console, add the authoritative rules file to source control, and validate it against the app's required collections. Do not replace deployed rules based on this audit alone.

### Medium — Preserve one source of truth for service-type metadata

**Files:** `src/pages/ActiveRequestsPage.jsx`, `src/pages/ServiceRequestPage.jsx`, `src/components/RequestFilters.jsx`, `src/components/TicketForm.jsx`, `src/constants/serviceTypes.js`

Some parts of the app now use configured service-type categories and tuning flags, while other controls still derive options or labels from request data or hard-coded fallback lists. These are not always equivalent to the configured category, especially for custom service types.

**Recommendation:** Define one normalized service-type model and use it for form options, team filters, tuning decisions, generated requests, and labels. Keep a single documented fallback list for first-run settings.

### Medium — Avoid unbounded Firestore listener/read growth

**File:** `src/services/tickets.js`

`subscribeTickets()` subscribes to the entire request and piano collections, then creates two child-collection listeners per request. `getTickets()` also fetches time-entry and update subcollections per request. This increases reads and active listeners as request history grows.

**Recommendation:** Measure current collection sizes and read costs before redesigning. Consider querying only active requests where appropriate, loading completed history on demand, and consolidating child data when it is fetched. Preserve the existing live-update behavior on piano detail pages.

### Medium — Consolidate Apps Script bridge transport

**Files:** `src/services/messaging.js`, `src/pages/GazellePianosPage.jsx`, `src/pages/SettingsPage.jsx`

The endpoint URL is now centralized, but the hidden-form/iframe transport and message-origin checks are still implemented separately. Their timeout, cleanup, and origin-validation behavior is not uniform.

**Recommendation:** Move the common transport into one small bridge service with explicit allowed origins, request correlation, timeout handling, and cleanup. Keep action-specific payload parsing in callers.

### Medium — Consolidate CSS overrides carefully

**File:** `src/styles.css`

The stylesheet is approximately 49 KB and contains repeated definitions for `.request-filters` and several successive blocks for `.gazelle-piano-list .piano-card` and its details. Some later blocks override earlier styling from previous iterations.

**Recommendation:** Merge the Gazelle panel rules into one base block plus clearly ordered responsive overrides. Do this with desktop and mobile visual regression checks; broad deletion of cascading rules without a browser comparison could change the UI.

### Medium — Review developer scripts and defaults

**Files:** `package.json`, `scripts/initializeFirestoreAdmin.js`, `scripts/seedServiceRequests.js`

- `firestore:init` writes `defaultDueDays: 7`, while client-side fallbacks use 14 days. Confirm whether the initialization default is intentional.
- `seedServiceRequests.js` manually parses `.env` and uses the Firebase client SDK. Its success depends on the configured rules/auth environment; it should not be assumed to bypass authorization.
- There is no dedicated lint or automated test script in `package.json`.

**Recommendation:** Document which scripts are safe for development versus production. Add automated checks for the build, request state transitions, service-type normalization, and bridge response handling before further large refactors.

### Low — Documentation is partly stale

**Files:** `docs/USER_GUIDE.md`, `src/pages/HelpPage.jsx`

Some guidance still describes a general Pianos page with add/edit/delete controls, while the current navigation presents Gazelle Pianos and uses those records as external source records. Keep help text aligned with the actual deployed UI and clarify how staff should request additions or corrections to Gazelle records.

## Verification checklist

- [x] Inspected request orchestration, Firestore ticket/piano services, settings, technician/location services, form components, route/navigation components, package configuration, and major CSS sections.
- [x] Removed the confirmed unused/redundant imports, helper functions, duplicate field, no-op demo script alias, and tracked `.DS_Store` listed above.
- [x] Corrected the confirmed Gazelle cache-resolution gap in `getTickets()`.
- [x] Corrected configured service-type handling and clear-request notification behavior on the main request list.
- [x] Add a repeatable `npm test` command using Node's built-in test runner, with tests for tuning classification and configured multi-trigger service types.
- [x] Add `.github/workflows/quality.yml` to run `npm ci`, unit tests, and a production build on pushes and pull requests targeting `main`.
- [ ] Confirm the new GitHub Actions quality workflow passes on the final `main` head.
- [ ] Run browser tests for both local and Gazelle piano request flows.
- [ ] Verify a real Gazelle service-history write, including the retry/duplicate case.
- [ ] Confirm deployed Firestore rules and the deployed Firebase app match the reviewed source.
- [x] Centralize work-log/Gazelle synchronization policy across the detail and main request pages.
- [ ] Consolidate the remaining duplicated request-action and notification orchestration after tests cover both paths.
- [ ] Consolidate CSS only after desktop and mobile visual checks exist.

## Verification limits

This review did not execute a production browser session, perform a live Gazelle mutation, or read/write production Firestore records. The Apps Script bridge's server-side idempotency and deployed authorization rules must be verified independently. The report distinguishes source-level corrections from those outstanding runtime checks.


## Follow-up pass — test baseline and shared sync policy

**Changes made after the initial audit:**

- Added `npm test` using Node's built-in test runner; no additional test dependency was introduced.
- Added `.github/workflows/quality.yml` to install the lockfile with `npm ci`, run unit tests, and build the production bundle on pushes and pull requests to `main`.
- Added tests for configured tuning types, non-tuning types, custom service-type tuning flags, legacy tuning fallback, and default multi-trigger mappings.
- Added `isTuningService()` as the shared tuning classifier and used it in both request pages, ticket creation, and ticket-clear lock-release logic.
- Added `src/services/requestActions.js` to centralize unsynced work-log selection, technician-name enrichment, Gazelle sync, and Firestore sync-marker writes. Both request pages now use this helper for log-hours and clear-request paths.
- Removed obsolete per-page imports and duplicate sync code.

**Still unverified:** The quality workflow was added, but its passing result has not yet been confirmed here. No live browser test or Gazelle mutation was performed. Server-side idempotency is still an open risk because the Apps Script source and deployed implementation have not been independently inspected; a timeout after Gazelle accepts a log can still leave the client unsure whether retrying is safe.


## Follow-up pass — CI consolidation and transition consistency

**Changes made on 2026-10-26:**

- Consolidated the quality, syntax, and production build checks into `.github/workflows/ci.yml`.
- Removed the redundant `.github/workflows/quality.yml` and `.github/workflows/isolated-build.yml`; Firebase Hosting deployment remains a separate workflow.
- Changed CI dependency installation to `npm ci` so builds use the committed lockfile rather than potentially changing dependency resolution.
- Expanded CI syntax validation to the maintained Firestore scripts and the Apps Script `Code.gs` and `Messaging.gs` source files.
- Passed configured service-type settings into clear, reopen, update, and delete ticket operations from both request pages.
- Corrected tuning-state recalculation when an open request's service type changes, so a prior type's `isTuning` flag is not blindly carried to the new type.

**Verification:** CI passed for commit `fe9b8aa4acbdbd4db09ac792aeb4e9d516718567` before the latest CI expansion. The expanded CI workflow is running on the latest commit; its result is not yet confirmed in this report. Firebase Hosting deployment was also in progress at the time of this update.

**Still open:**

- Server-side Gazelle history idempotency is not implemented. The current Apps Script `logGazelleServiceHistory` action writes the Gazelle client log and then returns success; it does not persist a stable operation key to prevent a retry from creating a duplicate if execution is interrupted after Gazelle accepts the mutation.
- Deployed Firestore security rules have not been inspected or changed. The absence of a tracked root rules file remains unresolved.
- Firestore listener/read optimization and CSS consolidation remain deferred until representative browser checks can verify that behavior and layouts are preserved.
- No live Gazelle history mutation has been run as part of this pass. Firebase Hosting deployment does not deploy the Apps Script web app; changes to `Code.gs` require a separate Apps Script deployment.


## Follow-up pass — server-side Gazelle history retry safety

**Changes made on 2026-10-26:**

- The app now sends a stable operation ID derived from the service-request ID and sorted Firestore work-log entry IDs. Retries for the same set of work logs reuse the same key.
- Apps Script validates the operation ID, hashes it into a bounded Script Properties key, and uses a script lock to atomically claim new operations.
- A completed operation returns its saved result instead of creating another Gazelle client-log entry.
- The server records a confirmed history write before attempting the last-tuned update. If the date update fails, a retry can resume that step without creating the history entry again.
- If a createClientLog call has an uncertain result (for example, the remote service accepted it but the bridge timed out before receiving the response), the server leaves the operation pending and refuses an automatic retry. This is intentionally conservative: the user must inspect Gazelle history before any manual reset. Without a Gazelle-supported idempotency key or a reliable way to query a created log by operation ID, exactly-once delivery cannot be guaranteed.
- CI now syntax-checks the repository Apps Script source as JavaScript, in addition to the Node.js scripts and frontend unit/build checks.

**Important deployment boundary:** Firebase Hosting deployment does not deploy the Apps Script web app. The updated `scripts/gazelle-apps-script/Code.gs` must be copied/deployed to the existing Apps Script deployment separately. Until that deployment is updated, the server-side idempotency protection is not active in production. The frontend change is compatible with the new server requirement, but live integration remains unverified.

**Still open / blocked on authorized production access:**

- No deployed Firestore security-rules source was found in the repository, and the available GitHub access cannot inspect the live Firebase rules. Do not create replacement rules based on assumptions; retrieve the deployed rules from Firebase Console/CLI with an authorized account, then review them.
- No live Gazelle mutation or production Firestore read/write was performed.
- Firestore listener optimization and stylesheet consolidation are deferred until representative browser/usage measurements and desktop/mobile regression checks are available. The current listener model attaches time-entry and update listeners per request; changing it without tests could affect real-time history and closed-request views.
- The operation ledger uses Apps Script Script Properties. It should be monitored for storage growth; an eventual bounded retention/archival strategy is needed, but completed keys must not be expired while clients may retry old operations.

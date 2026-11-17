# Gazelle Apps Script backend (no Firebase billing)

This backend uses Google Apps Script for Gazelle GraphQL calls and supports a staged authentication migration: legacy API-key authentication remains the default when a legacy key is configured, while OAuth2 can be authorized and tested separately before an administrator switches the active mode. It does **not** deploy Cloud Functions, use Secret Manager, or require enabling Firebase billing. It leaves the React app's existing environment variables and GitHub secrets unchanged.

## Files

- `Code.gs`: dual authentication selection (legacy API key or OAuth2), OAuth callback, token storage/refresh, Firebase user-token verification, Gazelle piano queries, service-history mutations, and the form-POST endpoint used by the React app.
- `Bridge.html`: readiness handshake for the Apps Script HTMLService sandbox. Requests are submitted to `doPost` because HTMLService runs in a nested Google-hosted frame and direct `postMessage` RPC is unreliable.
- `appsscript.json`: required OAuth scopes for outbound API calls and Firestore REST access.

## One-time setup

1. Open the Google Apps Script project that owns the registered callback URL:
   `https://script.google.com/a/macros/msteinert.com/s/AKfycbxAW9xuK9qoyFnLGimWxg8ptM0Kx7oF6PIl_MKvdCn1TUtUbNNtF5c5UbweI6AwsBXo/exec`
2. Replace the project's server code with the latest `Code.gs` from this folder, including `doPost(e)`.
3. Add an HTML file named `Bridge` and copy in the latest `Bridge.html`.
4. In **Project Settings**, enable **Show `appsscript.json` manifest file**. Copy the repository's `appsscript.json` contents into the Apps Script manifest, preserving both `script.external_request` and `cloud-platform` scopes. Save and authorize the new scopes when prompted.
5. In the Google Cloud project used by Firebase (`piano-service-d09e8`), ensure the **Cloud Firestore API** is enabled. Grant the Google account that owns/runs this Apps Script the **Cloud Datastore User** role (`roles/datastore.user`) on that project. The script uses its owner's OAuth token; no service-account private key is needed.
6. Open **Project Settings → Script Properties** and set:
   - `GAZELLE_API_KEY` (if the existing deployment uses a legacy key): preserve the current Gazelle API key here. The script continues using it by default until OAuth2 is explicitly selected. Do not commit this value.
   - `GAZELLE_APPLICATION_ID`: the Application ID from the Gazelle developer portal.
   - `GAZELLE_APPLICATION_SECRET`: the Application Secret from the Gazelle developer portal. Do not commit this value.
   - `GAZELLE_REDIRECT_URI`: the exact Apps Script web app `/exec` URL shown above.
   - `GAZELLE_AUTH_MODE`: leave unset or set to `auto` to preserve legacy-key-first behavior; use `oauth` only after authorization and testing. The admin page can change this setting without editing Script Properties.
   - `FIREBASE_WEB_API_KEY`: the existing `VITE_FIREBASE_API_KEY` value from the ticketing app's GitHub repository secrets. This is the Firebase web API key, not a service-account key.
   - `FIRESTORE_PROJECT_ID`: `piano-service-d09e8` (the Firebase project ID).
7. In **Deploy → Manage deployments**, edit the existing web app deployment, select **New version**, and deploy it. Keep the same deployment URL so the Gazelle callback registration remains valid. Redeploy Apps Script whenever `Code.gs` or `Bridge.html` changes; the GitHub/Firebase deployment does not update Apps Script.
8. Configure the web app to execute as **you**. The bridge validates the ticketing app's Firebase ID token against Firebase Identity Toolkit and permits only verified `@msteinert.com` accounts. If your Workspace policy permits it, set access to **Anyone** so Gazelle's OAuth redirect and the embedded bridge can load without third-party Google-login cookies; unauthenticated calls cannot retrieve data because each server action verifies the Firebase ID token. If Workspace policy does not allow this access mode, use the broadest permitted mode and test the callback/bridge in Safari.
9. In the Gazelle developer portal, keep this exact Apps Script URL registered as a callback. The Firebase Hosting callback `https://piano-service-d09e8.web.app/gazelle/callback` is not used by this architecture and can be removed after the Apps Script flow works.

## Initialize the cache and schedule daily refreshes

1. After adding the updated `Code.gs`, `Bridge.html`, manifest scopes, and Script Properties, run `installDailyGazelleRefresh` once from the Apps Script editor and accept the requested authorization. This creates a daily trigger around 3 AM in the script's time zone.
2. Run `refreshGazellePianosScheduled` manually once from the Apps Script editor to perform the initial cache fill, or use **Refresh Gazelle Data** on the Gazelle Pianos page after deploying the updated React app. A successful refresh stores piano documents in `gazellePianosCache` and the last-successful-refresh timestamp in `gazellePianoCacheMetadata/current`.
3. Redeploy the Apps Script web app as a new version after updating `Code.gs`; deploying Firebase Hosting does not update the Apps Script deployment.

## Sync completed service requests to Gazelle

When a ticket linked to a Gazelle piano is cleared, the React app calls the Apps Script bridge to create a Gazelle client-log entry using the linked client ID, piano ID, and a summary of the request and logged work notes. If the ticket is marked as a tuning service, the bridge also updates the piano's `manualLastService` date to the work date. Non-tuning tickets never change that date. This does not complete or create a Gazelle appointment.

After updating `Code.gs`, redeploy the Apps Script web app as a **new version** using the existing deployment URL. Updating the GitHub repository or Firebase Hosting alone does not update the deployed Apps Script backend. If the service-history mutation succeeds but the last-tuned update fails, the app reports the partial failure so the service-history entry is not mistaken for a failed write.

## OAuth2 authorization and staged cutover

1. Deploy the updated React app through the existing GitHub Actions workflow and deploy the updated Apps Script `Code.gs` as a new version, keeping the same `/exec` URL.
2. Sign in to the ticketing app as the verified `service@msteinert.com` account and open **Kayla’s super secret page**.
3. In the same browser, sign in to Gazelle as `service@msteinert.com`, then select **Authorize Gazelle with service@msteinert.com**. Complete the Gazelle consent flow in the popup. The callback state is single-use and expires after ten minutes.
4. Confirm the page reports OAuth2 consent completed. This does not change the active authentication method. Verify that Gazelle displayed `service@msteinert.com`; the bridge restricts who can initiate authorization but cannot independently identify the Gazelle account from the token response.
5. Select **Test OAuth2 without switching**. This makes a one-record `allClients` GraphQL request directly to Gazelle, does not touch Firestore, and leaves the active authentication unchanged.
6. After that succeeds, use the existing app functions (piano retrieval, client lookup, refresh, and service-history logging) during a planned test window. Then select **Switch active authentication to OAuth2**. The page can switch back to API-key authentication if the legacy key is still configured.
7. Do not revoke the old API key until OAuth2 has been used successfully for all required operations.

## Test

1. Deploy the updated React app through the existing GitHub Actions workflow.
2. Sign in to the ticketing app with a verified `@msteinert.com` account and open **Gazelle Pianos**.
3. If the cache has never been filled, the page attempts an initial refresh automatically. Otherwise, use **Refresh Gazelle Data** to force a sync.
4. Confirm the piano count and **Last refreshed** timestamp update after a successful sync. The page should use Firestore on subsequent visits rather than refetching all Gazelle records.

## Security and limitations

- The Gazelle application secret and access/refresh tokens are stored in Apps Script Script Properties, not in the React bundle or this repository.
- The Apps Script backend verifies the Firebase ID token server-side and enforces verified `@msteinert.com` email.
- OAuth state is random, one-time, expires after ten minutes, and can only be initiated by the verified ticketing-app account `service@msteinert.com`. The administrator must also ensure that the Gazelle browser session used for consent is signed in as that same account.
- OAuth2 authorization requires a refresh token; if Gazelle does not return one, the callback fails without switching or replacing the active legacy authentication.
- The legacy API key is retained in Apps Script Script Properties and remains active until an administrator explicitly switches to OAuth2. Never put the API key, application secret, or OAuth tokens in the React app or repository.
- The refresh reads the small `locations` collection from Firestore, collects distinct Gazelle client IDs from active locations, and queries `allPianos` separately with `filters: { clientId: $clientId }` for each linked client. It paginates only those clients' pianos, validates each client's pagination against Gazelle's `totalCount`, and refuses to update the cache if a response is incomplete, has missing IDs, or returns a piano associated with another client. Completed-tuning history enrichment is limited to those relevant pianos.
- The refresh writes only the dedicated `gazellePianosCache` collection and its `gazellePianoCacheMetadata/current` status document. After a complete successful Gazelle fetch, stale cache documents are removed; service-request and normal piano collections are not changed.
- Cache writes are made in batches. If Gazelle pagination is incomplete or duplicate IDs are detected, the refresh fails before writing a new snapshot. Do not remove the Firestore IAM role or `cloud-platform` scope while the scheduled trigger is in use.
- OAuth access tokens are refreshed automatically when expired or within five minutes of expiry. Rotated refresh tokens are saved when Gazelle returns them.
- This is a low-cost/no-billing path, but it is still subject to Apps Script quotas and your Google Workspace administrator's deployment policy.

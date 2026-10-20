import { useState } from 'react';

const styles = {
  page: { maxWidth: 1000, margin: '0 auto', padding: '24px 16px 48px' },
  panel: { background: 'var(--panel-bg, #fff)', border: '1px solid var(--border-color, #ddd)', borderRadius: 10, padding: 18, marginTop: 16 },
  button: { display: 'inline-block', padding: '10px 14px', borderRadius: 6, border: '1px solid #777', color: 'inherit', textDecoration: 'none', font: 'inherit' },
  muted: { color: 'var(--muted-text, #666)' },
};

export default function GazelleTestPage() {
  const [showDetails, setShowDetails] = useState(false);

  return (
    <main style={styles.page}>
      <h1>Gazelle API — Proof of Concept</h1>
      <p style={styles.muted}>OAuth feasibility check for the piano service ticketing app.</p>

      <section style={styles.panel}>
        <h2 style={{ marginTop: 0 }}>Can this connect directly from React?</h2>
        <p><strong>Not with Gazelle's documented OAuth flow.</strong></p>
        <p>
          Gazelle's official instructions require the integration's <code>client_secret</code> when exchanging
          the authorization code for access and refresh tokens. A React app runs in the user's browser, so
          putting that secret in the app would expose it to anyone who can load the site.
        </p>
        <p>
          Gazelle's published instructions do not describe a browser-safe public-client or PKCE flow.
          That means a secure token exchange needs a server-side component; it cannot safely be completed
          by Firebase Hosting alone.
        </p>
        <p>
          The Firebase Cloud Functions setup has been removed from this proof of concept because its
          deployment requires enabling Google Cloud services that this project cannot currently enable
          without billing. No Gazelle credentials or existing environment variables were changed.
        </p>
        <a
          href="https://gazelleapp.io/docs/graphql/private/authentication/"
          target="_blank"
          rel="noreferrer"
          style={styles.button}
        >
          Open Gazelle's OAuth documentation
        </a>
      </section>

      <section style={styles.panel}>
        <button
          type="button"
          onClick={() => setShowDetails((value) => !value)}
          aria-expanded={showDetails}
          style={{ ...styles.button, cursor: 'pointer', background: 'transparent' }}
        >
          {showDetails ? 'Hide technical details' : 'Show technical details'}
        </button>
        {showDetails && (
          <div style={{ marginTop: 16 }}>
            <p><strong>Authorization URL</strong></p>
            <code>https://gazelleapp.io/developer/oauth/authorize</code>
            <p><strong>Token URL</strong></p>
            <code>https://gazelleapp.io/developer/oauth/token</code>
            <p>
              The documented token request includes <code>client_id</code>, <code>client_secret</code>,
              <code> code</code>, <code>grant_type</code>, and <code>redirect_uri</code>. No
              <code> code_verifier</code> or PKCE parameters are documented.
            </p>
            <p style={styles.muted}>
              This conclusion is based on Gazelle's published documentation. It does not rule out an
              undocumented public-client flow; Gazelle would need to confirm whether one is supported.
            </p>
          </div>
        )}
      </section>
    </main>
  );
}

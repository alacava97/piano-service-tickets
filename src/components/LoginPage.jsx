import { useState } from 'react';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { auth } from '../firebase';

const ALLOWED_DOMAIN = 'msteinert.com';

export default function LoginPage() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleGoogleSignIn() {
    setBusy(true);
    setError('');

    try {
      const provider = new GoogleAuthProvider();
      // This hints Google's account chooser; the email check below enforces the domain.
      provider.setCustomParameters({ hd: ALLOWED_DOMAIN, prompt: 'select_account' });

      const result = await signInWithPopup(auth, provider);
      const email = result.user.email?.trim().toLowerCase() ?? '';

      if (!result.user.emailVerified || !email.endsWith(`@${ALLOWED_DOMAIN}`)) {
        await auth.signOut();
        setError(`Access is restricted to verified Google accounts ending in @${ALLOWED_DOMAIN}.`);
      }
    } catch (signInError) {
      if (signInError?.code === 'auth/popup-closed-by-user') {
        setError('Sign-in was cancelled. Please try again when you are ready.');
      } else if (signInError?.code === 'auth/popup-blocked') {
        setError('Your browser blocked the Google sign-in window. Allow pop-ups and try again.');
      } else {
        setError('We could not sign you in with Google. Please try again or contact your administrator.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-brand-mark" aria-hidden="true">P</div>
        <p className="login-eyebrow">M. Steinert & Sons</p>
        <h1 id="login-title">Piano Service Tickets</h1>
        <p className="login-description">
          Sign in with your company Google account to access service tickets and piano records.
        </p>

        <button className="google-sign-in-button" type="button" onClick={handleGoogleSignIn} disabled={busy}>
          <span className="google-g" aria-hidden="true">G</span>
          {busy ? 'Connecting to Google…' : 'Continue with Google'}
        </button>

        {error && <p className="login-error" role="alert">{error}</p>}

        <p className="login-restriction">
          <span aria-hidden="true">🔒</span> Authorized accounts only · @msteinert.com
        </p>
      </section>
      <p className="login-footer">Secure access for M. Steinert & Sons team members</p>
    </main>
  );
}

// The Android app opens this website inside itself for the features it has no
// screen of its own for. It arrives with a one-time sign-in token in the URL
// fragment (never sent to a server or logged), so the person is signed in as
// the same account. Only honoured inside the app, so a link in an ordinary
// browser can't sign anyone in.
import { signInWithCustomToken, signOut } from 'firebase/auth';
import { firebaseAuth } from './firebase';
import { authService } from './authService';

export async function completeAppHandoff(): Promise<void> {
  const match = window.location.hash.match(/^#handoff=([\w.-]+)$/);
  if (!match) return;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  if (!navigator.userAgent.includes('PathanaShakthiApp') || !firebaseAuth) return;
  try {
    // Whoever was signed in here before must not stay if this fails.
    authService.logout();
    await signOut(firebaseAuth);
    const credential = await signInWithCustomToken(firebaseAuth, match[1]);
    const response = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${await credential.user.getIdToken()}` } });
    const data = await response.json();
    if (response.ok && data.session) authService.saveSession(data.session);
  } catch (error) {
    console.error('App sign-in handoff failed:', error);
  }
}

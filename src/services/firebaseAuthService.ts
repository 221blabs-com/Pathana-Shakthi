import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut,
  type UserCredential,
} from 'firebase/auth';
import { firebaseAuth, isFirebaseConfigured } from './firebase';
import { UserRole, UserSession } from '../types';

const requireAuth = () => {
  if (!isFirebaseConfigured || !firebaseAuth) {
    throw new Error(
      'Firebase is not configured. Add the VITE_FIREBASE_* variables to .env.'
    );
  }

  return firebaseAuth;
};

const getBackendSession = async (
  credential: UserCredential
): Promise<UserSession> => {
  const idToken = await credential.user.getIdToken(true);

  const response = await fetch('/api/auth/me', {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  const data = await response.json();

  if (!response.ok || !data.session) {
    throw new Error(
      data.error ||
        'The Firebase account is not linked to a Pathana Shakthi profile.'
    );
  }

  return data.session as UserSession;
};

// Firebase's own messages ("Firebase: Error (auth/invalid-credential).")
// mean nothing to a teacher; say what actually went wrong.
const friendlyAuthError = (error: unknown): Error => {
  const code = (error as { code?: string })?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-login-credentials':
      return new Error('Incorrect password or PIN. Please check it and try again.');
    case 'auth/too-many-requests':
      return new Error('Too many wrong attempts. Please wait a few minutes and try again.');
    case 'auth/network-request-failed':
      return new Error('No internet connection to the login server. Please check your network and try again.');
    case 'auth/user-disabled':
      return new Error('This account has been disabled. Please contact your school administrator.');
    default:
      return error instanceof Error ? error : new Error('Unable to sign in.');
  }
};

const isWrongCredential = (error: unknown) =>
  ['auth/invalid-credential', 'auth/wrong-password', 'auth/invalid-login-credentials'].includes(
    (error as { code?: string })?.code || ''
  );

export const firebaseAuthService = {
  async loginWithPassword(
    email: string,
    password: string,
    role: Exclude<UserRole, 'student'>
  ): Promise<UserSession> {
    const auth = requireAuth();

    let credential: UserCredential;
    try {
      credential = await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (error) {
      // Phone keyboards often add a trailing space to a typed PIN.
      if (isWrongCredential(error) && password.trim() && password.trim() !== password) {
        try {
          credential = await signInWithEmailAndPassword(auth, email.trim(), password.trim());
        } catch (retryError) {
          throw friendlyAuthError(retryError);
        }
      } else {
        throw friendlyAuthError(error);
      }
    }

    const session = await getBackendSession(credential);

    if (session.role !== role) {
      await signOut(auth);

      throw new Error(
        `This account is not authorized for the ${role} workspace.`
      );
    }

    return session;
  },

  // Students sign in with their class and roll number. The server looks the
  // child up in the class roster and answers with a signed Firebase custom
  // token for that child's own account (uid student_<id>), so the browser
  // never gets to say which student it is.
  async loginStudentByRoll(schoolCode: string, grade: string, rollNumber: string, pin?: string): Promise<UserSession> {
    const auth = requireAuth();
    let response: Response;
    try {
      response = await fetch('/api/auth/student-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schoolCode, grade, rollNumber, pin: pin || undefined }),
      });
    } catch {
      throw new Error('No internet connection. Please check and try again.');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.token || !data.session) {
      const error = new Error(data.error || 'Could not sign in right now. Please try again.') as Error & { code?: string };
      if (data.code) error.code = data.code;
      throw error;
    }
    if (auth.currentUser) await signOut(auth);
    await signInWithCustomToken(auth, data.token);
    return data.session as UserSession;
  },

  // Firebase mails a reset link if the address has an account; the answer is
  // the same either way, so this can't be used to find out who has one.
  async sendReset(email: string): Promise<void> {
    try {
      await sendPasswordResetEmail(requireAuth(), email.trim());
    } catch (error) {
      if ((error as { code?: string })?.code !== 'auth/user-not-found') throw friendlyAuthError(error);
    }
  },

  async changePassword(current: string, next: string): Promise<void> {
    const auth = requireAuth();
    const user = auth.currentUser;
    if (!user?.email) throw new Error('Please sign in again, then change the password.');
    const email = user.email;
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(email, current));
    } catch (error) {
      throw friendlyAuthError(error);
    }
    const response = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken(true)}` },
      body: JSON.stringify({ newPassword: next }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Could not change the password right now.');
    // Changing it signs every device out; sign this one back in.
    await signInWithEmailAndPassword(auth, email, next);
  },

  async createFacultyAccount(
    email: string,
    password: string
  ): Promise<string> {
    const auth = requireAuth();

    const credential = await createUserWithEmailAndPassword(
      auth,
      email.trim(),
      password
    );

    return credential.user.uid;
  },

  async logout(): Promise<void> {
    if (firebaseAuth) {
      await signOut(firebaseAuth);
    }
  },
};
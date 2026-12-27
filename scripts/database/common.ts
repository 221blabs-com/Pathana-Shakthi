// Shared by backup.ts, cleanup.ts and restore.ts. See docs/DATABASE.md.
import { readFileSync } from 'node:fs';
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { DocumentReference, GeoPoint, Timestamp, getFirestore, type Firestore } from 'firebase-admin/firestore';

export interface Project {
  id: string;
  db: Firestore;
  auth: Auth;
}

/** `--name value` and `--flag` arguments. */
export function args(argv = process.argv.slice(2)): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) throw new Error(`Unexpected argument: ${argv[i]}`);
    const name = argv[i].slice(2);
    out[name] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
  }
  return out;
}

/**
 * A project from its service-account key file. With the emulators running
 * (FIRESTORE_EMULATOR_HOST set) `--project <id>` needs no key.
 */
export function openProject(keyFile: string | undefined, projectId: string | undefined): Project {
  let app;
  let id = projectId || '';
  if (keyFile) {
    const key = JSON.parse(readFileSync(keyFile, 'utf8'));
    if (!key.project_id || !key.private_key) throw new Error(`${keyFile} is not a service-account key file.`);
    if (projectId && projectId !== key.project_id) throw new Error(`The key is for ${key.project_id}, not ${projectId}.`);
    id = key.project_id;
    app = initializeApp({ credential: cert(key), projectId: id }, id);
  } else {
    if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST || !id) {
      throw new Error('Give the service-account key file (--key), or --project with both emulators running.');
    }
    app = initializeApp({ projectId: id }, id);
  }
  return { id, db: getFirestore(app), auth: getAuth(app) };
}

// ---- Values JSON can't hold ----

export function encode(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return typeof value === 'number' && !Number.isFinite(value) ? { __type: 'number', value: String(value) } : value;
  }
  if (value instanceof Timestamp) return { __type: 'timestamp', s: value.seconds, n: value.nanoseconds };
  if (value instanceof GeoPoint) return { __type: 'geopoint', lat: value.latitude, lng: value.longitude };
  if (value instanceof DocumentReference) return { __type: 'ref', path: value.path };
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return { __type: 'bytes', base64: Buffer.from(value).toString('base64') };
  if (Array.isArray(value)) return value.map(encode);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)]));
}

export function decode(value: any, db: Firestore): any {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => decode(v, db));
  if (value.__type === 'timestamp') return new Timestamp(value.s, value.n);
  if (value.__type === 'geopoint') return new GeoPoint(value.lat, value.lng);
  if (value.__type === 'ref') return db.doc(value.path);
  if (value.__type === 'bytes') return Buffer.from(value.base64, 'base64');
  if (value.__type === 'number') return Number(value.value);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, decode(v, db)]));
}

export interface HashConfig {
  algorithm: 'SCRYPT';
  base64_signer_key: string;
  base64_salt_separator: string;
  rounds: number;
  mem_cost: number;
}

/** The "Password hash parameters" text exactly as the Firebase console shows it (or the same as JSON). */
export function parseHashConfig(text: string): HashConfig {
  const read = (name: string) => text.match(new RegExp(`"?${name}"?\\s*:\\s*"?([A-Za-z0-9+/=_-]+)`))?.[1] || '';
  const config: HashConfig = {
    algorithm: 'SCRYPT',
    base64_signer_key: read('base64_signer_key'),
    base64_salt_separator: read('base64_salt_separator'),
    rounds: Number(read('rounds')),
    mem_cost: Number(read('mem_cost')),
  };
  if (read('algorithm') !== 'SCRYPT' || !config.base64_signer_key || !config.rounds || !config.mem_cost) {
    throw new Error('That is not the Firebase console\'s password hash parameters.');
  }
  return config;
}

export interface Manifest {
  project: string;
  takenAt: string;
  documents: number;
  collections: Record<string, number>;
  accounts: number;
  accountsWithPasswordHash: number;
}

export const FILES = { documents: 'documents.jsonl', accounts: 'accounts.json', manifest: 'manifest.json' };

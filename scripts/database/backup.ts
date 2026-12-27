// Copies every document (with sub-collections) and every sign-in account of a
// Firebase project into a folder on this computer. Changes nothing.
//   npx tsx scripts/database/backup.ts --key old-key.json
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CollectionReference } from 'firebase-admin/firestore';
import { FILES, args, encode, openProject, type Manifest, type Project } from './common';

export async function backup(project: Project, folder: string): Promise<Manifest> {
  if (existsSync(join(folder, FILES.manifest))) throw new Error(`${folder} already holds a backup.`);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = join(folder, FILES.documents);
  writeFileSync(file, '', { mode: 0o600 });
  const manifest: Manifest = { project: project.id, takenAt: new Date().toISOString(), documents: 0, collections: {}, accounts: 0, accountsWithPasswordHash: 0 };

  const walk = async (collection: CollectionReference, name: string) => {
    // listDocuments also returns "empty" parents that only hold sub-collections.
    const refs = await collection.listDocuments();
    for (let i = 0; i < refs.length; i += 100) {
      for (const snap of await project.db.getAll(...refs.slice(i, i + 100))) {
        if (snap.exists) {
          appendFileSync(file, JSON.stringify({ path: snap.ref.path, data: encode(snap.data()) }) + '\n');
          manifest.documents += 1;
          manifest.collections[name] = (manifest.collections[name] || 0) + 1;
        }
        for (const sub of await snap.ref.listCollections()) await walk(sub, `${name}/*/${sub.id}`);
      }
    }
  };
  for (const collection of await project.db.listCollections()) await walk(collection, collection.id);

  const accounts: unknown[] = [];
  let pageToken: string | undefined;
  do {
    const page = await project.auth.listUsers(1000, pageToken);
    for (const user of page.users) {
      accounts.push(user.toJSON());
      // "REDACTED" (base64) comes back when the key may not read password hashes.
      if (user.passwordHash && user.passwordHash !== Buffer.from('REDACTED').toString('base64')) manifest.accountsWithPasswordHash += 1;
    }
    pageToken = page.pageToken;
  } while (pageToken);
  manifest.accounts = accounts.length;
  writeFileSync(join(folder, FILES.accounts), JSON.stringify(accounts, null, 1), { mode: 0o600 });
  // Written last: its presence means the backup is complete.
  writeFileSync(join(folder, FILES.manifest), JSON.stringify(manifest, null, 2), { mode: 0o600 });
  return manifest;
}

if (process.argv[1]?.endsWith('backup.ts')) {
  const a = args();
  const project = openProject(a.key, a.project);
  const folder = a.out || join('backups', `${project.id}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  backup(project, folder).then(
    (m) => {
      console.log(`Backed up ${m.documents} documents and ${m.accounts} accounts of ${m.project} to ${folder}`);
      console.table(m.collections);
      console.log('This folder holds children\'s names and account data: keep it private and off Git.');
    },
    (error) => {
      console.error(error.message || error);
      process.exit(1);
    },
  );
}

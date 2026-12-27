// Writes a backup into a Firebase project: the company's new one, or the same
// one to undo a cleanup. Only counts unless --write is given.
//   npx tsx scripts/database/restore.ts --key company-key.json --backup backups/<folder> --write
//   ... --hash-config hash.json   keep staff passwords (see docs/DATABASE.md)
//   ... --merge                   allow a project that already has data
import { createReadStream, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { UserImportOptions, UserImportRecord } from 'firebase-admin/auth';
import { FILES, args, decode, openProject, parseHashConfig, type HashConfig, type Project } from './common';
import { readBackup } from './cleanup';

export async function restore(project: Project, folder: string, opts: { merge?: boolean; hash?: HashConfig } = {}) {
  const manifest = readBackup(folder);
  if (!opts.merge && (await project.db.listCollections()).length) {
    throw new Error(`${project.id} already has data. Add --merge to write over it.`);
  }
  const writer = project.db.bulkWriter();
  const failures: string[] = [];
  let documents = 0;
  for await (const line of createInterface({ input: createReadStream(join(folder, FILES.documents)) })) {
    if (!line) continue;
    const { path, data } = JSON.parse(line);
    writer.set(project.db.doc(path), decode(data, project.db)).then(
      () => (documents += 1),
      (error) => failures.push(`${path}: ${error.message}`),
    );
  }
  await writer.close();

  const saved: any[] = JSON.parse(readFileSync(join(folder, FILES.accounts), 'utf8'));
  const redacted = Buffer.from('REDACTED').toString('base64');
  // An account already there is left alone: importing over it would replace it, password and all.
  const present = new Set<string>();
  for (let i = 0; i < saved.length; i += 100) {
    const found = await project.auth.getUsers(saved.slice(i, i + 100).map((u) => ({ uid: u.uid })));
    found.users.forEach((u) => present.add(u.uid));
  }
  const accounts: UserImportRecord[] = saved.filter((u) => !present.has(u.uid)).map((u) => ({
    uid: u.uid,
    email: u.email,
    emailVerified: u.emailVerified,
    displayName: u.displayName,
    photoURL: u.photoURL,
    phoneNumber: u.phoneNumber,
    disabled: u.disabled,
    customClaims: u.customClaims,
    metadata: { creationTime: u.metadata?.creationTime, lastSignInTime: u.metadata?.lastSignInTime },
    ...(opts.hash && u.passwordHash && u.passwordHash !== redacted
      ? { passwordHash: Buffer.from(u.passwordHash, 'base64'), passwordSalt: Buffer.from(u.passwordSalt || '', 'base64') }
      : {}),
  }));
  const options: UserImportOptions | undefined = opts.hash && {
    hash: {
      algorithm: opts.hash.algorithm,
      key: Buffer.from(opts.hash.base64_signer_key, 'base64'),
      saltSeparator: Buffer.from(opts.hash.base64_salt_separator, 'base64'),
      rounds: opts.hash.rounds,
      memoryCost: opts.hash.mem_cost,
    },
  };
  let imported = 0;
  for (let i = 0; i < accounts.length; i += 1000) {
    const batch = accounts.slice(i, i + 1000);
    const result = await project.auth.importUsers(batch, batch.some((u) => u.passwordHash) ? options : undefined);
    imported += result.successCount;
    for (const e of result.errors) failures.push(`account ${batch[e.index].email || batch[e.index].uid}: ${e.error.message}`);
  }
  return {
    documents,
    expectedDocuments: manifest.documents,
    accounts: imported,
    accountsAlreadyThere: present.size,
    expectedAccounts: manifest.accounts,
    passwordsKept: accounts.filter((u) => u.passwordHash).length,
    failures,
  };
}

if (process.argv[1]?.endsWith('restore.ts')) {
  (async () => {
    const a = args();
    if (!a.backup) throw new Error('Give --backup <folder>.');
    const project = openProject(a.key, a.project);
    const manifest = readBackup(a.backup);
    console.log(`Backup of ${manifest.project} (${manifest.takenAt}): ${manifest.documents} documents, ${manifest.accounts} accounts -> ${project.id}`);
    if (a.write !== 'true') return console.log('Nothing was changed. Add --write to copy it.');
    const hash = a['hash-config'] ? parseHashConfig(readFileSync(a['hash-config'], 'utf8')) : undefined;
    const result = await restore(project, a.backup, { merge: a.merge === 'true', hash });
    console.log(`Wrote ${result.documents}/${result.expectedDocuments} documents and ${result.accounts}/${result.expectedAccounts} accounts (${result.passwordsKept} with their password; ${result.accountsAlreadyThere} already there).`);
    if (!hash && result.accounts) console.log('No --hash-config: staff must use "Forgot password" once. Children are not affected.');
    if (result.failures.length) {
      console.error(result.failures.join('\n'));
      process.exit(1);
    }
  })().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}

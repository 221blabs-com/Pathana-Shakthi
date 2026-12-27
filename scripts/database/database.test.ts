import test from 'node:test';
import assert from 'node:assert/strict';
import { Timestamp, GeoPoint } from 'firebase-admin/firestore';
import { args, decode, encode, parseHashConfig } from './common';
import { judgeStudent } from './sample';

const seeded = { name: 'Aarav Reddy', grade: 'Class 1', rollNumber: '1', stars: 0, completedStoryIds: [], dailyActivity: {} };

test('only untouched seeded children count as sample', () => {
  assert.equal(judgeStudent('PS20261001', seeded, false), 'sample');
  assert.equal(judgeStudent('PS20261001', { ...seeded, stars: 5 }, false), 'sample-used');
  assert.equal(judgeStudent('PS20261001', seeded, true), 'sample-used');
  assert.equal(judgeStudent('PS20261001', { ...seeded, pinHash: 'x' }, false), 'sample-used');
  // Renamed, moved or added in the app: a real child.
  assert.equal(judgeStudent('PS20261001', { ...seeded, name: 'Anitha' }, false), 'real');
  assert.equal(judgeStudent('PS20261001', { ...seeded, addedBy: 't1' }, false), 'real');
  assert.equal(judgeStudent('abc123', seeded, false), 'real');
});

test('values JSON cannot hold come back as they were', () => {
  const data = { at: new Timestamp(5, 6), place: new GeoPoint(17.3, 78.4), bytes: Buffer.from('hi'), list: [1, null, { n: NaN }] };
  const back = decode(JSON.parse(JSON.stringify(encode(data))), {} as any);
  assert.ok(back.at.isEqual(data.at) && back.place.isEqual(data.place) && back.bytes.equals(data.bytes));
  assert.ok(Number.isNaN(back.list[2].n));
});

test('arguments', () => {
  assert.deepEqual(args(['--key', 'k.json', '--delete', '--backup', 'b']), { key: 'k.json', delete: 'true', backup: 'b' });
  assert.throws(() => args(['key.json']));
});

test('password hash parameters as the console shows them', () => {
  const text = `hash_config {\n  algorithm: SCRYPT,\n  base64_signer_key: ab+/c==,\n  base64_salt_separator: Bw==,\n  rounds: 8,\n  mem_cost: 14,\n}`;
  const config = parseHashConfig(text);
  assert.deepEqual(config, { algorithm: 'SCRYPT', base64_signer_key: 'ab+/c==', base64_salt_separator: 'Bw==', rounds: 8, mem_cost: 14 });
  assert.deepEqual(parseHashConfig(JSON.stringify({ hash_config: config })), config);
  assert.throws(() => parseHashConfig('rounds: 8'));
});

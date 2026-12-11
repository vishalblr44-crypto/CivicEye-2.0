import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  readEvidenceFile,
  removeEvidenceFile,
  saveEvidenceFile
} from '../storage/localEvidenceStore.js';

test('evidence store saves, reads, and removes valid files in local mode', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'civiceye-evidence-'));
  const previousDir = process.env.EVIDENCE_STORAGE_DIR;
  const previousMode = process.env.EVIDENCE_STORAGE_MODE;
  process.env.EVIDENCE_STORAGE_DIR = dir;
  process.env.EVIDENCE_STORAGE_MODE = 'local';
  t.after(async () => {
    if (previousDir === undefined) delete process.env.EVIDENCE_STORAGE_DIR;
    else process.env.EVIDENCE_STORAGE_DIR = previousDir;
    if (previousMode === undefined) delete process.env.EVIDENCE_STORAGE_MODE;
    else process.env.EVIDENCE_STORAGE_MODE = previousMode;
    await rm(dir, { recursive: true, force: true });
  });

  const payload = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const saved = await saveEvidenceFile(payload, 'image/jpeg');
  assert.match(saved.storageKey, /^[a-f0-9-]{36}$/);
  assert.equal(saved.extension, '.jpg');

  const loaded = await readEvidenceFile(saved.storageKey, 'image/jpeg');
  assert.deepEqual(loaded, payload);

  await removeEvidenceFile(saved.storageKey, 'image/jpeg');
  await assert.rejects(
    readEvidenceFile(saved.storageKey, 'image/jpeg'),
    error => error.code === 'ENOENT'
  );
});

test('evidence store rejects invalid storage keys and unsupported media types', async () => {
  await assert.rejects(
    readEvidenceFile('../etc/passwd', 'image/jpeg'),
    /Evidence file key is invalid/
  );
  await assert.rejects(
    saveEvidenceFile(Buffer.from('hello'), 'text/plain'),
    /Unsupported or empty evidence file/
  );
});

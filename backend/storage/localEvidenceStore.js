import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const defaultDirectory = fileURLToPath(new URL('../private-evidence/', import.meta.url));
const extensions = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['video/mp4', '.mp4'],
  ['video/webm', '.webm']
]);

function storageDirectory() {
  return resolve(process.env.EVIDENCE_STORAGE_DIR || defaultDirectory);
}

export async function saveEvidenceFile(buffer, mimeType) {
  const extension = extensions.get(mimeType);
  if (!extension || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Unsupported or empty evidence file.');
  }
  const storageKey = randomUUID();
  const destination = join(storageDirectory(), `${storageKey}${extension}`);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, buffer, { flag: 'wx', mode: 0o600 });
  return { storageKey, extension };
}

export async function readEvidenceFile(storageKey, mimeType) {
  if (typeof storageKey !== 'string' || !/^[a-f0-9-]{36}$/.test(storageKey)) {
    throw new Error('Evidence file key is invalid.');
  }
  const extension = extensions.get(mimeType);
  if (!extension) throw new Error('Evidence media type is invalid.');
  return readFile(join(storageDirectory(), `${storageKey}${extension}`));
}

export async function removeEvidenceFile(storageKey, mimeType) {
  if (typeof storageKey !== 'string' || !/^[a-f0-9-]{36}$/.test(storageKey)) return;
  const extension = extensions.get(mimeType) || extname(storageKey);
  if (!extension || extension.includes('..') || extension.includes('/') || extension.includes('\\')) return;
  await rm(join(storageDirectory(), `${storageKey}${extension}`), { force: true });
}

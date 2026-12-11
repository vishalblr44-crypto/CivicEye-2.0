import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';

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

function getGridFSBucket() {
  if (process.env.EVIDENCE_STORAGE_MODE === 'local') return null;
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) return null;
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'evidence' });
}

export async function saveEvidenceFile(buffer, mimeType) {
  const extension = extensions.get(mimeType);
  if (!extension || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Unsupported or empty evidence file.');
  }
  const storageKey = randomUUID();
  const filename = `${storageKey}${extension}`;
  const bucket = getGridFSBucket();
  if (bucket) {
    await new Promise((resolveUpload, rejectUpload) => {
      const uploadStream = bucket.openUploadStream(filename, {
        metadata: { storageKey, mimeType }
      });
      uploadStream.once('error', rejectUpload);
      uploadStream.once('finish', resolveUpload);
      uploadStream.end(buffer);
    });
    return { storageKey, extension };
  }

  const destination = join(storageDirectory(), filename);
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
  const filename = `${storageKey}${extension}`;

  const bucket = getGridFSBucket();
  if (bucket) {
    const existing = await bucket.find({ filename }).sort({ uploadDate: -1 }).limit(1).toArray();
    if (existing.length > 0) {
      return new Promise((resolveRead, rejectRead) => {
        const chunks = [];
        const downloadStream = bucket.openDownloadStream(existing[0]._id);
        downloadStream.on('data', chunk => chunks.push(chunk));
        downloadStream.once('error', rejectRead);
        downloadStream.once('end', () => resolveRead(Buffer.concat(chunks)));
      });
    }
  }

  return readFile(join(storageDirectory(), filename));
}

export async function removeEvidenceFile(storageKey, mimeType) {
  if (typeof storageKey !== 'string' || !/^[a-f0-9-]{36}$/.test(storageKey)) return;
  const extension = extensions.get(mimeType) || extname(storageKey);
  if (!extension || extension.includes('..') || extension.includes('/') || extension.includes('\\')) return;
  const filename = `${storageKey}${extension}`;

  const bucket = getGridFSBucket();
  if (bucket) {
    const files = await bucket.find({ filename }).toArray();
    await Promise.all(files.map(file => bucket.delete(file._id).catch(() => {})));
  }

  await rm(join(storageDirectory(), filename), { force: true });
}

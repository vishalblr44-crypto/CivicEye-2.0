import { removeEvidenceFile, saveEvidenceFile } from '../storage/localEvidenceStore.js';

export function parseCaptions(rawCaptions, fileCount) {
  if (rawCaptions === undefined || rawCaptions === '') {
    return Array.from({ length: fileCount }, () => '');
  }
  let captions;
  try {
    captions = JSON.parse(rawCaptions);
  } catch {
    throw new Error('Evidence captions must be a JSON array.');
  }
  if (
    !Array.isArray(captions) ||
    captions.length !== fileCount ||
    captions.some(caption => typeof caption !== 'string' || caption.trim().length > 240)
  ) {
    throw new Error('Add a caption of up to 240 characters for each uploaded file.');
  }
  return captions.map(caption => caption.trim());
}

function safeFileName(name) {
  const normalized = name.replace(/\\/g, '/').split('/').pop() || 'evidence';
  return normalized.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 180) || 'evidence';
}

export async function persistEvidenceFiles(files, {
  uploadedBy,
  captions,
  requestId = null
}) {
  const saved = [];
  try {
    for (const [index, file] of files.entries()) {
      const mimeType = file.verifiedMime || file.mimetype;
      const { storageKey } = await saveEvidenceFile(file.buffer, mimeType);
      saved.push({
        storageKey,
        fileName: safeFileName(file.originalname || 'evidence'),
        mimeType,
        size: file.size,
        caption: captions[index],
        kind: mimeType.startsWith('image/') ? 'image' : 'video',
        uploadedBy,
        requestId
      });
    }
    return saved;
  } catch (error) {
    await Promise.all(saved.map(file => removeEvidenceFile(file.storageKey, file.mimeType)));
    throw error;
  }
}

export async function discardEvidenceFiles(files = []) {
  await Promise.all(files.map(file => removeEvidenceFile(file.storageKey, file.mimeType)));
}

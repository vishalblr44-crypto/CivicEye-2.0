import multer from 'multer';

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_TOTAL_BYTES = 50 * 1024 * 1024;
const MAX_FILES = 6;
const MAX_VIDEOS = 2;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/webm'
]);

export function detectEvidenceMime(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) return 'image/jpeg';
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) return 'image/png';
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) return 'image/webp';
  if (buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp') return 'video/mp4';
  if (buffer.length >= 4 && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) {
    return 'video/webm';
  }
  return null;
}

export function validateEvidenceFiles(files = []) {
  if (!Array.isArray(files) || files.length === 0) {
    return { error: 'Choose at least one photo or video.' };
  }
  if (files.length > MAX_FILES) {
    return { error: `Upload no more than ${MAX_FILES} files at a time.` };
  }

  let totalBytes = 0;
  let videoCount = 0;
  const verifiedFiles = [];
  for (const file of files) {
    totalBytes += file.size;
    const detectedMime = detectEvidenceMime(file.buffer);
    if (!ALLOWED_MIME_TYPES.has(file.mimetype) || detectedMime !== file.mimetype) {
      return { error: 'One or more files are not a supported image or video.' };
    }
    if (file.size > MAX_FILE_BYTES) {
      return { error: 'Each file must be 25 MB or smaller.' };
    }
    if (file.mimetype.startsWith('image/') && file.size > 8 * 1024 * 1024) {
      return { error: 'Each photo must be 8 MB or smaller.' };
    }
    if (file.mimetype.startsWith('video/')) videoCount += 1;
    verifiedFiles.push({ ...file, verifiedMime: detectedMime });
  }

  if (videoCount > MAX_VIDEOS) {
    return { error: `Upload no more than ${MAX_VIDEOS} videos at a time.` };
  }
  if (totalBytes > MAX_TOTAL_BYTES) {
    return { error: 'The total upload size must be 50 MB or smaller.' };
  }
  return { files: verifiedFiles };
}

const evidenceParser = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_BYTES,
    files: MAX_FILES,
    fields: 12,
    fieldSize: 64 * 1024
  },
  fileFilter(_req, file, callback) {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      callback(new Error('Choose JPG, PNG, WEBP, MP4, or WEBM files only.'));
      return;
    }
    callback(null, true);
  }
}).array('evidence', MAX_FILES);

export function receiveEvidence(req, res, next) {
  evidenceParser(req, res, error => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      const message = error.code === 'LIMIT_FILE_SIZE'
        ? 'Each upload must be 25 MB or smaller.'
        : error.code === 'LIMIT_FILE_COUNT'
          ? `Upload no more than ${MAX_FILES} files at a time.`
          : 'Unable to process the selected files.';
      return res.status(400).json({ message });
    }
    return res.status(400).json({ message: error.message || 'Invalid evidence upload.' });
  });
}

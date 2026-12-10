import assert from 'node:assert/strict';
import test from 'node:test';
import { detectEvidenceMime, validateEvidenceFiles } from '../middleware/evidenceUpload.js';

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00]);

test('evidence validation accepts supported image signatures', () => {
  assert.equal(detectEvidenceMime(jpeg), 'image/jpeg');
  const result = validateEvidenceFiles([{
    buffer: jpeg,
    size: jpeg.length,
    mimetype: 'image/jpeg'
  }]);
  assert.equal(result.error, undefined);
  assert.equal(result.files[0].verifiedMime, 'image/jpeg');
});

test('evidence validation rejects mismatched signatures and oversized photos', () => {
  const mismatch = validateEvidenceFiles([{
    buffer: jpeg,
    size: jpeg.length,
    mimetype: 'image/png'
  }]);
  assert.match(mismatch.error, /not a supported/);

  const tooLarge = validateEvidenceFiles([{
    buffer: jpeg,
    size: 8 * 1024 * 1024 + 1,
    mimetype: 'image/jpeg'
  }]);
  assert.match(tooLarge.error, /photo must be 8 MB/);
});

// Web Crypto reader shared by the private rehearsal and the optional dashboard review.
const utf8 = new TextDecoder('utf-8', {fatal: true});
const encoder = new TextEncoder();
const maxPlainBytes = 8000000;
const decode = val => {
  if (typeof val !== 'string' || val.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(val))
    throw Error('INVALID_REVIEW_ENVELOPE');
  return Uint8Array.from(atob(val), c => c.charCodeAt(0));
};
const hash = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
  n => n.toString(16).padStart(2, '0')).join('');

async function readBounded(compressed) {
  const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const chunks = [];
  let length = 0;
  while (true) {
    const {value, done} = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxPlainBytes) {
      await reader.cancel();
      throw Error('REVIEW_SIZE_LIMIT');
    }
    chunks.push(value);
  }
  return JSON.parse(utf8.decode(await new Blob(chunks).arrayBuffer()));
}

export async function readReview({betaBytes, decryptBeta, passphrase, encryptedReview}) {
  const beta = await decryptBeta(JSON.parse(utf8.decode(betaBytes)), passphrase);
  if (encryptedReview == null) return {beta, review: null};
  if (encryptedReview.byteLength > 12000000) throw Error('REVIEW_SIZE_LIMIT');
  const value = JSON.parse(utf8.decode(encryptedReview));
  const salt = decode(value.salt), nonce = decode(value.nonce), cipher = decode(value.ciphertext);
  if (value.schema !== 'radar_receipt_envelope_v1' || salt.length !== 16 || nonce.length !== 12
      || cipher.length < 16 || await hash(cipher) !== value.ciphertext_sha256) throw Error('INVALID_REVIEW_ENVELOPE');
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000},
    material, {name: 'AES-GCM', length: 256}, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: nonce,
    additionalData: encoder.encode('radar_receipt_journal_v1')}, key, cipher);
  const review = await readBounded(plain);
  if (review.schema !== 'h25_parallel_review_v1' || review.model !== 'H25_study_v7'
      || review.beta_feed_sha256 !== await hash(betaBytes) || review.publication_performed !== false
      || review.decisions.at(-1)?.session !== beta.session) throw Error('H25_REVIEW_LINEAGE_MISMATCH');
  return {beta, review};
}

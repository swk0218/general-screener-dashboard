import {test, expect} from '@playwright/test';
import {createCipheriv, createHash, pbkdf2Sync, randomBytes} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {dailyFixture} from '../fixtures/radar-packets.mjs';
import {SIGNAL_REFERENCES} from '../../src/features/radar/signal-references.js';

test('legacy Radar and optional encrypted H25 comparison use separate browser views', async ({page}) => {
  const passphrase = 'TEST_ONLY_browser_comparison';
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  function seal(raw, aad) {
    const salt = randomBytes(16), iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', pbkdf2Sync(passphrase,salt,600000,32,'sha256'),iv);
    cipher.setAAD(Buffer.from(aad));
    const bytes = Buffer.concat([cipher.update(raw),cipher.final(),cipher.getAuthTag()]);
    return {salt:salt.toString('base64'), iv:iv.toString('base64'), ciphertext:bytes.toString('base64'), hash:hash(bytes)};
  }
  const packet = dailyFixture(true,true);
  const b = seal(Buffer.from(JSON.stringify(packet)), 'market_radar_v1');
  const beta = JSON.stringify({envelope_version:'market_radar_encrypted_v1',algorithm:'AES-256-GCM',
    kdf:'PBKDF2-SHA256',iterations:600000,salt:b.salt,iv:b.iv,ciphertext:b.ciphertext,payload_hash_kind:'ciphertext_sha256',payload_hash:b.hash});
  const model='H25_study_v7', reference='fa0397f88fab903eebbf28e945e129ba0f75a50545d2cf9e91d999509f556ed1';
  const rows={}, normalization={};
  for(const side of ['top','bottom']) {
    const score=packet.scores[side];
    rows[side]={score,threshold:score,emitted:true,active:true,event_id:model+'/'+packet.session+'/'+side};
    normalization[side]={...SIGNAL_REFERENCES[packet.session.slice(0,4)][side],native_score:score,proximity:1,excess:0};
  }
  const decision={model,session:packet.session,reference_sha256:reference,eligible:true,rows,
    gauge:{presentation_version:'h25-original-signal-distance-v1',reference_version:reference,score:null,
      level:'CONFLICT',mixed:true,mixed_strength:1,normalization}};
  const body={schema:'h25_parallel_review_v1',model,reference_sha256:reference,publication_performed:false,
    beta_feed_sha256:hash(Buffer.from(beta)),decisions:[decision]};
  function encryptReview(value) {
    const c=seal(deflateSync(JSON.stringify(value)),'radar_receipt_journal_v1');
    return JSON.stringify({schema:'radar_receipt_envelope_v1',salt:c.salt,nonce:c.iv,
      ciphertext:c.ciphertext,ciphertext_sha256:c.hash});
  }
  const review=encryptReview(body), forged=structuredClone(body);
  // At q90 a changed median leaves proximity, excess and both issues internally consistent.
  forged.decisions[0].gauge.normalization.top.q50 += 0.01;
  const altered=encryptReview(forged);
  await page.goto('/');
  const result=await page.evaluate(async args=>{
    const {readRadarReview}=await import('/src/features/radar/radar-review.js');
    const enc=new TextEncoder(), bytes=enc.encode(args.beta);
    const old=await readRadarReview(bytes,args.passphrase);
    const both=await readRadarReview(bytes,args.passphrase,enc.encode(args.review));
    let rejected=false;
    try { await readRadarReview(bytes,args.passphrase,enc.encode(args.altered)); }
    catch (error) { rejected=error.message==='H25_ANNUAL_HEAD_MISMATCH'; }
    return {old:old.h25, rejected, same:JSON.stringify(old.beta)===JSON.stringify(both.beta),
      score:both.h25.gauge.score, level:both.h25.gauge.level, events:[both.h25.rows.top.emitted,both.h25.rows.bottom.emitted]};
  },{beta,review,altered,passphrase});
  expect(result).toEqual({old:null,rejected:true,same:true,score:null,level:'CONFLICT',events:[true,true]});
});

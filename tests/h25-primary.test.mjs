import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRadarDelivery} from '../src/features/radar/radar-contract.js';
import {authenticateAnnualHeads,isH25Schedule} from '../src/features/radar/h25-primary.js';
import {unavailableEngineStatus} from '../src/features/radar/observation-status.js';
import {primaryFixture,partialPrimaryFixture,regularPrimaryFixture} from './fixtures/h25-primary.mjs';

test('H25 primary validates its annual reference, states and close deadline',async()=>{
  for(const args of [[false,false,false],[true,false,false],[false,true,false],[true,true,false],[false,false,true]]){
    const packet=primaryFixture(...args);
    assert.equal(validateRadarDelivery(packet),packet);
    await authenticateAnnualHeads(packet);
  }
  for(const change of [
    p=>{p.h25.rows.bottom.last_external=501;},p=>{p.h25.rows.top.kept_count++;},
    p=>{p.observation.computed_at_utc='2026-03-12T21:30:00.000001Z';},
    p=>{p.timing.deadline_utc='2026-03-12T22:30:00Z';},
    p=>{p.h25.cnn_headline_at_utc='2026-03-12T19:59:59Z';},p=>{p.gauge.score=50;},
    p=>{p.h25.rows.bottom.event_id=null;},p=>{p.native_details.bottom.cnn_bottom_score=0;},p=>{p.model_version='future';},
    p=>{p.session='2027-03-12';},p=>{p.observation.source_receipts.CNN.received_at_utc='2026-03-12T20:15:00Z';}
  ]){
    const packet=primaryFixture(true,true);
    change(packet);assert.throws(()=>validateRadarDelivery(packet));
  }
  const partial=partialPrimaryFixture();
  assert.equal(validateRadarDelivery(partial).events.top,true);
  const {radarPresentation}=await import('../src/features/radar/radar-presentation.js');
  const view=radarPresentation(partial);
  assert.equal(view.displayScore,null);assert.equal(view.eventKind,'top');assert.equal(view.headline,'고점 경보 발생');
  for(const side of ['bottom','top']){
    const p=partialPrimaryFixture(side),o=p.observation,now=Date.parse('2026-03-13T12:00:00Z');
    for(const state of ['FAILED','STALE']){
      const status={...unavailableEngineStatus(),status:state,failure_code:state==='FAILED'?'SOURCE_FETCH_FAILED':null,
        source_session:p.session,expected_session:'2026-03-13',schedule:'XNYS_CLOSE_PLUS_57',
        input_admitted_at_utc:o.first_seen_at_utc,model_computed_at_utc:o.computed_at_utc,
        latest_attempt_at_utc:'2026-03-13T10:00:00Z',next_scheduled_at_utc:'2026-03-13T21:00:00Z',
        engine_result_id:'c'.repeat(64),feed_cipher_sha256:'d'.repeat(64)};
      const retained=radarPresentation(p,status,now);
      assert.equal(retained.eventKind,side);assert.equal(retained.displayScore,null);
      assert.equal(retained.stale,true);assert.equal(retained.freshnessNote,'이전 자료 유지');
      assert.equal(radarPresentation(p,{...status,source_session:'2026-03-11'},now).eventKind,'unavailable');
    }
  }
  assert.equal(isH25Schedule('XNYS_CLOSE_PLUS_57'),true);
  assert.equal(isH25Schedule('XNYS_CLOSE_PLUS_60'),true);
  assert.equal(isH25Schedule('XNYS_CLOSE_PLUS_90'),false);
  const changed=primaryFixture();changed.h25.heads.top.q50+=1e-15;
  await assert.rejects(authenticateAnnualHeads(changed),/ANNUAL_HEAD_MISMATCH/);
});

test('ordinary Radar route binds the original H25 display to the regular schedule and keeps the research clock',async t=>{
  const {createCipheriv,createHash,pbkdf2Sync}=await import('node:crypto');
  const {loadOptionalRadarDelivery}=await import('../src/features/radar/radar-envelope.js');
  const {radarPresentation}=await import('../src/features/radar/radar-presentation.js');
  const {DAILY_SCHEDULE,modelLabel}=await import('../src/features/radar/h25-primary.js');
  const p=regularPrimaryFixture(false,true),o=p.observation,day='2026-03-13';
  const at=o.first_seen_at_utc,end=o.computed_at_utc;
  const pass='TEST_ONLY_regular_dashboard',hash=x=>createHash('sha256').update(x).digest('hex');
  const salt=Buffer.alloc(16,4),iv=Buffer.alloc(12,9);
  const cipher=createCipheriv('aes-256-gcm',pbkdf2Sync(pass,salt,600000,32,'sha256'),iv);
  cipher.setAAD(Buffer.from('market_radar_v1'));
  const ciphertext=Buffer.concat([cipher.update(JSON.stringify(p)),cipher.final(),cipher.getAuthTag()]);
  const feed=JSON.stringify({envelope_version:'market_radar_encrypted_v1',algorithm:'AES-256-GCM',
    kdf:'PBKDF2-SHA256',iterations:600000,salt:salt.toString('base64'),iv:iv.toString('base64'),
    ciphertext:ciphertext.toString('base64'),payload_hash:hash(ciphertext),payload_hash_kind:'ciphertext_sha256'});
  const status={...unavailableEngineStatus(),status:'DATED',source_session:p.session,expected_session:p.session,
    schedule:DAILY_SCHEDULE,source_market_close_utc:o.source_market_close_utc,
    input_admitted_at_utc:at,model_computed_at_utc:end,latest_attempt_at_utc:end,
    next_scheduled_at_utc:day+'T12:40:00Z',engine_result_id:'c'.repeat(64),feed_cipher_sha256:hash(feed),failure_code:null};
  t.mock.method(globalThis,'fetch',async path=>new Response(path==='/status'?JSON.stringify(status):feed));
  const loaded=await loadOptionalRadarDelivery('/status','/feed',pass);
  assert.equal(modelLabel(loaded),'Kairos 1');
  assert.equal(loaded.model_version,'H25_study_v7');
  assert.equal(radarPresentation(loaded,status,Date.parse(end)).eventKind,'top');
  assert.equal(loaded.gauge.score,p.gauge.score);
  status.schedule='XNYS_CLOSE_PLUS_57';
  await assert.rejects(loadOptionalRadarDelivery('/status','/feed',pass),/BINDING/);
  for (const mutate of [
    p=>{p.h25.research_clock.clock_met=true;},p=>{p.timing.deadline_utc=p.h25.research_clock.deadline_utc;},
    p=>{p.observation.computed_at_utc=day+'T13:00:00.000001Z';},
    p=>{p.h25.next_session_open_utc=day+'T10:30:00Z';p.timing.deadline_utc=day+'T10:00:00Z';},
    p=>{p.h25.heads.top.q90+=.01;}
  ]){
    const changed=structuredClone(p);mutate(changed);assert.throws(()=>validateRadarDelivery(changed));
  }
});

test('ordinary one-sided H25 keeps only verified optional normalization',()=>{
  for(const side of ['bottom','top']){
    const p=regularPrimaryFixture(side==='bottom',side==='top'),other=side==='bottom'?'top':'bottom';
    p.scores[other]=p.h25.rows[other].score=null;
    delete p.gauge.normalization[other];
    Object.assign(p.gauge,{level:'UNAVAILABLE',score:null,reason:'MISSING_REQUIRED_CONTEXT_INPUT'});
    assert.equal(validateRadarDelivery(p).events[side],true);
    for(const key of ['q50','q90','native_score','excess','proximity']){
      const changed=structuredClone(p);
      changed.gauge.normalization[side][key]+=1e-10;
      assert.throws(()=>validateRadarDelivery(changed));
    }
    const phantom=structuredClone(p);
    phantom.gauge.normalization[other]=p.gauge.normalization[side];
    assert.throws(()=>validateRadarDelivery(phantom));
    p.gauge.normalization={};
    assert.equal(validateRadarDelivery(p).events[side],true);
  }
});

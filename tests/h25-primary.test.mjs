import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRadarDelivery} from '../src/features/radar/radar-contract.js';
import {authenticateAnnualHeads,isH25Schedule} from '../src/features/radar/h25-primary.js';
import {unavailableEngineStatus} from '../src/features/radar/observation-status.js';
import {primaryFixture,partialPrimaryFixture} from './fixtures/h25-primary.mjs';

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

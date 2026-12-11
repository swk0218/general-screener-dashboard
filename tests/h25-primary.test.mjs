import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRadarDelivery} from '../src/features/radar/radar-contract.js';
import {authenticateAnnualHeads} from '../src/features/radar/h25-primary.js';
import {primaryFixture} from './fixtures/h25-primary.mjs';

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
  const partial=primaryFixture(false,true);
  partial.scores.bottom=null;partial.h25.rows.bottom.score=null;
  Object.assign(partial.gauge,{score:null,level:'UNAVAILABLE',reason:'MISSING_REQUIRED_CONTEXT_INPUT',normalization:{}});
  assert.equal(validateRadarDelivery(partial).events.top,true);
  const {radarPresentation}=await import('../src/features/radar/radar-presentation.js');
  const view=radarPresentation(partial);
  assert.equal(view.displayScore,null);assert.equal(view.eventKind,'top');assert.equal(view.headline,'고점 경보 발생');
  const changed=primaryFixture();changed.h25.heads.top.q50+=1e-15;
  await assert.rejects(authenticateAnnualHeads(changed),/ANNUAL_HEAD_MISMATCH/);
});

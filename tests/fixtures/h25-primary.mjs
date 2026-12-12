import {dailyFixture} from './radar-packets.mjs';
import {H25_MODEL,H25_SCHEMA,H25_REFERENCE,H25_POLICY,DAILY_POLICY} from '../../src/features/radar/h25-primary.js';
import {SIGNAL_REFERENCES} from '../../src/features/radar/signal-references.js';

// Synthetic scores. The released 2026 thresholds are already in the legacy dashboard fixtures.
export function primaryFixture(bottom=false,top=false,mixed=false) {
  const p=dailyFixture(bottom,top,mixed), at='2026-03-12T20:40:00Z';
  p.schema_version=H25_SCHEMA; p.model_version=H25_MODEL;
  Object.assign(p.observation,{first_seen_at_utc:at,computed_at_utc:'2026-03-12T20:45:01Z',policy:H25_POLICY,
    source_market_close_utc:'2026-03-12T20:00:00Z',close90_eligible:true,latest_session_input_missing:[]});
  for(const receipt of Object.values(p.observation.source_receipts))receipt.received_at_utc=at;
  for(const m of Object.values(p.input_metadata))m.received_at_utc=at;
  p.timing={policy:H25_POLICY,eligible:true,reason:'WITHIN_H25_CLOSE_PLUS_90',
    decision_at_utc:'2026-03-12T20:45:00Z',deadline_utc:'2026-03-12T21:30:00Z'};
  Object.assign(p.native_details.bottom,{cnn_bottom_score:.95,cnn_bottom_q90:.9});
  p.verification.schema='h25_daily_model_math_v1';p.active={bottom,top};
  p.gauge.reference_version=H25_REFERENCE;p.gauge.presentation_version='h25-original-signal-distance-v1';
  p.h25={reference_year:2026,reference_sha256:H25_REFERENCE,session_index:500,heads:structuredClone(SIGNAL_REFERENCES['2026']),
    previous_decision_sha256:'a'.repeat(64),decision_sha256:'b'.repeat(64),cnn_headline_at_utc:'2026-03-12T20:25:00Z',rows:{}};
  for(const side of ['bottom','top']){
    const d=p.native_details[side],e=p.events[side];
    p.h25.rows[side]={score:p.scores[side],threshold:d.threshold,emitted:e,active:e,hold:false,
      shadow_new:e,source_gap:false,factory_emitted:e,order_veto:false,pullback_pass:true,h14_emitted:e,h25_veto:false,
      used_before:0,kept_count:Number(e),factory_count:Number(e),last_external:e?500:200,event_id:e?H25_MODEL+'/'+p.session+'/'+side:null};
  }
  return p;
}

export function partialPrimaryFixture(side='top') {
  const p=primaryFixture(side==='bottom',side==='top'), missing=side==='top'?'bottom':'top';
  p.scores[missing]=null;
  p.h25.rows[missing].score=null;
  Object.assign(p.gauge,{score:null,level:'UNAVAILABLE',reason:'MISSING_REQUIRED_CONTEXT_INPUT',normalization:{}});
  return p;
}

export function regularPrimaryFixture(bottom=false,top=false,mixed=false) {
  const p=primaryFixture(bottom,top,mixed),o=p.observation,day='2026-03-13';
  const at=day+'T10:17:00Z',decision=day+'T10:17:15Z',end=day+'T10:17:16Z';
  Object.assign(o,{policy:DAILY_POLICY,first_seen_at_utc:at,computed_at_utc:end,close90_eligible:false});
  for(const receipt of Object.values(o.source_receipts))receipt.received_at_utc=at;
  for(const receipt of Object.values(p.input_metadata))receipt.received_at_utc=at;
  p.h25.next_session_open_utc=day+'T13:30:00Z';
  p.h25.research_clock={policy:H25_POLICY,deadline_utc:p.timing.deadline_utc,clock_met:false};
  p.timing={policy:DAILY_POLICY,reason:'WITHIN_OPERATING_DEADLINE',eligible:true,decision_at_utc:decision,deadline_utc:day+'T13:00:00Z'};
  return p;
}

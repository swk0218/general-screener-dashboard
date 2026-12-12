import {dailyFixture,fixture} from './fixtures/radar-packets.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { MODEL_INPUTS, REFERENCE_INPUTS, validateRadarDelivery, FROZEN_MODEL_VERSION } from '../src/features/radar/radar-contract.js';
import { parseHashRoute, serializeHashRoute } from '../src/data/dashboard-model.js';
import { decryptRadarEnvelope,loadOptionalRadarDelivery } from '../src/features/radar/radar-envelope.js';
import {readFile} from 'node:fs/promises';
import { createCipheriv, pbkdf2Sync, randomBytes, createHash } from 'node:crypto';
import { inputGaugeCards,thresholdPosition,radarHeaderStatus } from '../src/features/radar/gauge-model.js';
import {validateObservationStatus,observationState} from '../src/features/radar/observation-status.js';
import {SIGNAL_REFERENCES,REFERENCE_HASH} from '../src/features/radar/signal-references.js';
import {unavailableEngineStatus} from '../src/features/radar/observation-status.js';
import {radarPresentation} from '../src/features/radar/radar-presentation.js';

async function createRadarTestServer() {
  const {createServer}=await import('vite');
  const {default:appConfig}=await import('../vite.config.mjs');
  return createServer({...appConfig,configFile:false,
    // React's plugin adds browser pre-bundles, so clear them after its config hook.
    plugins:[...appConfig.plugins,{name:'radar-ssr-test-only',enforce:'post',config(config) {
      config.optimizeDeps={noDiscovery:true,include:[]};
    }}],
    server:{middlewareMode:true,hmr:false,watch:null},appType:'custom',logLevel:'error'});
}

test('SSR-only test servers do not start browser dependency scans or warmup',async()=>{
  const server=await createRadarTestServer();
  try {
    assert.equal(server.config.optimizeDeps.noDiscovery,true);
    assert.deepEqual(server.config.optimizeDeps.include,[]);
    assert.equal(server.environments.client.depsOptimizer,undefined);
    assert.equal(server.config.server.warmup?.clientFiles?.length||0,0);
    assert.equal(server.config.server.hmr,false);
    assert.equal(server.config.server.watch,null);
  } finally {await server.close();}
});



test('daily model validates real signal extremes, conflicts and precise independent display math',()=>{
  for(const args of [[true,false],[false,true],[true,true],[false,false,true],[false,false]]) {
    const v=dailyFixture(...args);assert.equal(validateRadarDelivery(v),v);
    for(const mutate of [x=>x.controller_evaluated=false,x=>x.gauge.normalization.bottom.q90=.9,
      x=>x.gauge.normalization.top.proximity=NaN,x=>x.gauge.normalization.bottom.conditional_score=1,
      x=>x.observation.historical_first_seen_claimed=true]) {
      const bad=structuredClone(v);mutate(bad);assert.throws(()=>validateRadarDelivery(bad));
    }
  }
  const event=dailyFixture(true,false);event.timing.eligible=false;
  assert.throws(()=>validateRadarDelivery(event));
  const blocked=dailyFixture(true,false);blocked.native_details.bottom.vetoed=true;
  assert.throws(()=>validateRadarDelivery(blocked));
});

function unavailableDailyFixture() {
  const v=dailyFixture();
  v.scores={bottom:null,top:null};v.inputs.cnn_rank=null;
  Object.assign(v.gauge,{score:null,level:'UNAVAILABLE',mixed:false,reason:'MISSING_REQUIRED_CONTEXT_INPUT'});
  delete v.gauge.normalization;delete v.native_details;
  return v;
}

test('mixed and dual-event results require complete inputs and provenance regardless of scalar availability',()=>{
  for(const args of [[false,false,true],[true,true],[true,false],[false,true],[false,false]]) {
    const value=dailyFixture(...args);
    const mutations=[...MODEL_INPUTS.map(([key])=>v=>{v.inputs[key]=null;}),
      v=>v.references.vix=null,v=>v.input_positions.vix_rank=null,v=>delete v.input_metadata,v=>delete v.input_positions,
      v=>delete v.native_details,v=>delete v.observation.source_receipts,
      v=>delete v.observation.source_hashes,
      ...MODEL_INPUTS.map(([key])=>v=>{delete v.input_metadata[key];}),
      v=>v.input_metadata.cnn_rank.source_date='2026-03-11',
      v=>v.input_metadata.cnn_rank.source='',v=>v.input_metadata.cnn_rank.received_at_utc='2026-03-14T10:00:00Z',
      v=>v.inputs.cnn_rank=1.01,v=>v.inputs.cnn_score=101,v=>v.references.vix=0,v=>v.observation.latest_session_input_missing='VIX',
      v=>v.native_details.bottom.block_reasons=[{}]];
    for(const mutate of mutations) {
      const bad=structuredClone(value);mutate(bad);assert.throws(()=>validateRadarDelivery(bad));
    }
  }
  const partial=unavailableDailyFixture();delete partial.input_metadata;
  assert.throws(()=>validateRadarDelivery(partial));
});

test('Extreme requires the actual native score to meet sealed q90, never a supplied flag',()=>{
  for(const side of ['bottom','top']) {
    const value=dailyFixture(side==='bottom',side==='top');
    for(const score of [0,SIGNAL_REFERENCES['2026'][side].q90-1e-12]) {
      const bad=structuredClone(value),r=SIGNAL_REFERENCES['2026'][side];
      bad.scores[side]=score;
      Object.assign(bad.gauge.normalization[side],{native_score:score,
        proximity:Math.max(0,Math.min(1,(score-r.q50)/(r.q90-r.q50))),excess:0});
      // Keep every displayed value consistent with the old mapping; only the native event is false.
      assert.equal(bad.native_details[side].above_threshold,true);
      assert.throws(()=>validateRadarDelivery(bad));
    }
    assert.equal(validateRadarDelivery(value),value); // exact q90 equality is valid
    const wrongFlag=dailyFixture();wrongFlag.native_details[side].above_threshold=true;
    assert.throws(()=>validateRadarDelivery(wrongFlag));
  }
});

test('unavailable packets without native details render missing values without invented status',async()=>{
  const value=unavailableDailyFixture();value.observation.source_market_close_utc='2026-03-12T20:00:00Z';assert.equal(validateRadarDelivery(value),value);
  const server=await createRadarTestServer();
  try {
    const {RadarView}=await server.ssrLoadModule('/src/features/radar/RadarView.jsx');
    const {createElement}=await import('react');
    const {renderToStaticMarkup}=await import('react-dom/server');
    const invalid = [null, {...value,native_details:{bottom:null}}, {...value,gauge:{...value.gauge,reason:{}}}];
    for(const packet of invalid) {
      const html=renderToStaticMarkup(createElement(RadarView,{delivery:packet}));
      assert.match(html,/시장 신호 \(모델 미확인\)/);
      assert.doesNotMatch(html,/시장 신호 \(Beta\)/);
    }
    for(const packet of [value,dailyFixture(false,false,true),dailyFixture(true,true)]) {
      const html=renderToStaticMarkup(createElement(RadarView,{delivery:packet}));
      assert.match(html,/시장 신호 \(Beta\)/);
      if(packet===value){assert.match(html,/<strong>—<\/strong>/);assert.match(html,/03.12 Data/);assert.doesNotMatch(html,/radar-dial-needle|radar-headline is-normal|경보 없음/);}
      if(packet?.gauge?.mixed_strength===1&&packet.events.bottom===false)assert.match(html,/저점·고점 지표가 모두 강/);
      if(packet?.events?.bottom&&packet.events.top)assert.match(html,/저점·고점 경보 동시 발생/);
    }
  } finally {await server.close();}
});


test('input gauges use natural scales or verified ranks without inventing VIX bounds',()=>{
 const data=fixture();data.inputs.cnn_score=31.1714285714286;data.inputs.cnn_rank=.26;
 data.inputs.return20_risk=-.04;data.inputs.trend200_risk=.69;data.inputs.RV20_rank=.34;data.inputs.log_implied_realized=.37;
 data.references.vix=16.04;data.references.rsi14=50.246;
 const cards=inputGaugeCards(data);
 assert.equal(cards.model.length,5);assert.equal(cards.reference.length,3);
 assert.equal(cards.model[0].position,26);assert.equal(cards.model[1].position,null);assert.equal(cards.model[2].position,null);assert.equal(cards.model[4].position,null);
 assert.equal(cards.reference[0].position,data.inputs.cnn_score);assert.equal(cards.reference[1].position,null);assert.equal(cards.reference[1].value,16.04);
 assert.equal(cards.reference[2].position,50.246);
 data.input_positions={version:'frozen-input-prior-midrank-v1',window_sessions:252,minimum_valid:126,excludes_current:true,vix_rank:.42};
 assert.equal(inputGaugeCards(validateRadarDelivery(data)).reference[1].position,42);
 data.input_positions.version='synthetic';assert.throws(()=>validateRadarDelivery(data));
 assert.equal(inputGaugeCards(data).reference[1].position,null);
});
test('UI-only prior ranks require counts, current source match and sealed reference metadata',()=>{
 const data=fixture();data.references.vix=16.04;data.inputs.return20_risk=-1;data.inputs.trend200_risk=2;data.inputs.log_implied_realized=.7;
 data.input_positions={version:'frozen-input-prior-midrank-v2',window_sessions:252,minimum_valid:126,excludes_current:true,
 date:data.session,session:500,ui_only:true,reference_window_sha256:'a'.repeat(64),
 source_values:{VIX:16.04,return20_risk:-1,trend200_risk:2,log_implied_realized:.7},
 valid_counts:{vix_rank:252,return20_risk_rank:252,trend200_risk_rank:126,log_implied_realized_rank:252},
 vix_rank:.1,return20_risk_rank:0,trend200_risk_rank:1,log_implied_realized_rank:.5};
 const cards=inputGaugeCards(validateRadarDelivery(data));
 assert.equal(cards.reference[1].position,10);assert.equal(cards.reference[1].value,16.04);
 assert.equal(cards.model[1].position,0);assert.equal(cards.model[2].position,100);assert.equal(cards.model[4].position,50);
 for(const mutate of [p=>p.valid_counts.return20_risk_rank=125,p=>p.source_values.VIX=15,p=>p.date='2026-03-11',p=>p.ui_only=false,p=>p.trend200_risk_rank=1.1,p=>delete p.return20_risk_rank]) {
   const bad=structuredClone(data);mutate(bad.input_positions);assert.throws(()=>validateRadarDelivery(bad));
 }
 data.input_positions.return20_risk_rank=null;assert.equal(inputGaugeCards(validateRadarDelivery(data)).model[1].position,null);
 assert.equal(data.events.bottom,false);assert.equal(data.gauge.score,50);
});
test('native threshold position is descriptive and never derives warnings',()=>{
 assert.deepEqual(thresholdPosition(.5,.5),{score:50,threshold:50,delta:0,above:true});
 assert.equal(thresholdPosition(.9,null),null);
 assert.equal(thresholdPosition(1.1,.9),null);
 const data=fixture();data.operating_status='REPLAY_NO_FORWARD_ISSUE';
 assert.deepEqual(radarHeaderStatus(data),{date:'2026-03-12',label:'Radar 기준',status:'동결 연구',tone:'is-hold'});
 assert.equal(radarHeaderStatus(null).status,'자료 없음');
 data.operating_status='SHADOW';data.gauge.data_status='CACHED_STALE';assert.equal(radarHeaderStatus(data).status,'과거 자료');
 assert.equal(data.events.bottom,false);
});
test('Radar route stays separate from engine strategy routes',()=>{
  assert.equal(parseHashRoute('#/radar').view,'radar');
  assert.equal(serializeHashRoute({view:'radar'}),'#/radar');
});
test('unverified hold cannot issue events or display a signal gauge',()=>{
  for(const status of ['DATA_HOLD','NO_SIGNAL','SHADOW',undefined]) {
    const bad=fixture(0,'Extreme Low',true,false);bad.operating_status=status;
    assert.throws(()=>validateRadarDelivery(bad));
    const good=fixture(null,'UNAVAILABLE');good.operating_status=status;
    assert.equal(validateRadarDelivery(good).gauge.score,null);
  }
});
test('dated observation permits numbers but can never impersonate evaluated controllers or Extreme',()=>{
  const value=fixture(43,'Neutral');
  Object.assign(value,{operating_status:'OBSERVATION_COMPUTED',observation_only:true,controller_evaluated:false,
    active:{bottom:null,top:null},observation:{computed_at_utc:new Date().toISOString(),first_seen_at_utc:'2026-03-13T10:00:00Z',expected_session:value.session,policy:'SCORE_ONLY_NO_OPERATIONAL_ALERT',historical_first_seen_claimed:false,
      source_hashes:Object.fromEntries(['CNN','SPY','VIX'].map(s=>[s,'a'.repeat(64)])),
      source_receipts:Object.fromEntries(['CNN','SPY','VIX'].map(s=>[s,{raw_sha256:'a'.repeat(64),observation_date:value.session,received_at_utc:'2026-03-13T10:00:00Z'}]))},
    verification:{schema:'dated_observation_math_v1',immutable_panel_sha256:'73cf8db960ccee52b11adce0a39ea2789197bb997ca039fcf8d2d8c5a827f5d8',independent_features:true,raw_hashes_bound:true,exact_session_inputs:true,model_seal_verified:true,controller_evaluated:false,feature_tolerance:1e-12}});
  value.gauge.data_status='DATED_OBSERVATION';
  value.inputs=Object.fromEntries(MODEL_INPUTS.map(([k])=>[k,.5]));value.references={vix:16,rsi14:50};
  value.input_positions={version:'frozen-input-prior-midrank-v1',window_sessions:252,minimum_valid:126,excludes_current:true,vix_rank:.5};
  value.input_metadata=Object.fromEntries([...MODEL_INPUTS,...REFERENCE_INPUTS].map(([k])=>[k,{source:'TEST_ONLY',source_date:value.session,status:'DATED_OBSERVATION_NOT_ALERT',received_at_utc:'2026-03-13T10:00:00Z'}]));
  value.native_details={bottom:{threshold:.9,vetoed:null},top:{threshold:.9,vetoed:null}};
  assert.equal(validateRadarDelivery(value).gauge.score,43);
  const presentation=radarPresentation(value);
  assert.equal(presentation.displayScore,43);
  assert.equal(presentation.headline,'관측 점수만 표시');
  assert.equal(presentation.eventKind,'unavailable');
  const retained=structuredClone(value);
  Object.assign(retained.observation,{expected_session:'2026-03-13',collection_status:'FAILED_RETAINED_DATED',failure_code:'SOURCE_FETCH_FAILED',last_attempt_at_utc:new Date().toISOString()});
  retained.gauge.data_status='DATED_STALE_OBSERVATION';
  assert.equal(validateRadarDelivery(retained).gauge.score,43);
  for(const mutation of [v=>v.observation.failure_code='raw provider error',v=>v.observation.last_attempt_at_utc='invalid']) {
    const bad=structuredClone(retained);mutation(bad);assert.throws(()=>validateRadarDelivery(bad));
  }
  for(const mutate of [v=>v.events.bottom=true,v=>v.active.top=true,v=>v.evidence_ready=true,
    v=>v.controller_evaluated=true,v=>v.observation_only=false,v=>v.gauge.score=19,v=>v.gauge.score=80,
    v=>v.operating_status='DATA_HOLD',v=>v.observation.historical_first_seen_claimed=true,
    v=>v.inputs.cnn_rank=null,v=>delete v.verification,v=>delete v.input_metadata,
    v=>delete v.observation.source_receipts,v=>v.observation.source_hashes.SPY='b'.repeat(64),
    v=>delete v.observation.computed_at_utc,v=>v.observation.computed_at_utc='invalid',
    v=>v.observation.computed_at_utc=new Date(Date.now()+600000).toISOString(),
    v=>{v.observation.expected_session='2026-99-99';v.gauge.data_status='DATED_STALE_OBSERVATION';}]) {
    const bad=structuredClone(value);mutate(bad);assert.throws(()=>validateRadarDelivery(bad));
  }
});
// Synthetic legacy contract fixture, independent of deploy-time status conversion.
function legacyObservationStatusFixture(){return {schema_version:'radar_observation_status_v1',mode:'OBSERVATION_BETA',decision:'NO_SIGNAL',evidence_ready:false,
    model_score:null,events:{bottom:false,top:false},status:'OBSERVED_NO_SIGNAL',model_policy:'close90_v1_unchanged',collection_policy:'next_open_observation_only',historical_first_seen_claimed:false,
    market_close_utc:'2026-10-02T20:00:00Z',next_open_utc:'2026-10-05T13:30:00Z',computed_at_utc:'2026-10-03T10:00:10Z',next_scheduled_at_utc:'2026-10-06T10:00:00Z',
    source_market_close_utc:'2026-10-02T20:00:00Z',provider_updated_at_utc:'2026-10-02T23:59:58Z',first_seen_at_utc:'2026-10-03T10:00:00Z',received_at_utc:'2026-10-03T10:00:00Z',built_at_utc:null,published_at_utc:null,source_session:'2026-10-02'};}

test('daily status always remains NO_SIGNAL and expires at next open',()=>{
  const value=legacyObservationStatusFixture();
  assert.equal(validateObservationStatus(value),value);
  assert.equal(observationState(value,Date.parse('2026-10-04T10:00:00Z')),'OBSERVED_NO_SIGNAL');
  assert.equal(observationState(value,Date.parse(value.next_open_utc)),'STALE');
  for(const mutate of [v=>v.events.bottom=true,v=>v.decision='ALERT',v=>v.model_score=50,v=>v.first_seen_at_utc='2026-10-04T10:00:00Z']) {
    const bad=structuredClone(value);mutate(bad);assert.throws(()=>validateObservationStatus(bad));
  }
});
test('observation-only configuration never requests an absent model feed',async(t)=>{
  const status=legacyObservationStatusFixture();
  // This case models an absent feed, even after a real feed has been published.
  status.score_delivery_available=false;
  const requested=[];
  t.mock.method(globalThis,'fetch',async url=>{
    requested.push(url);assert.equal(url,'/status');return {ok:true,json:async()=>status};
  });
  assert.equal(await loadOptionalRadarDelivery('/status','/model-feed','TEST_ONLY_NOT_REAL'),null);
  assert.deepEqual(requested,['/status']);
});
test('published observation configuration requests the encrypted model feed',async(t)=>{
  const status=legacyObservationStatusFixture();
  status.score_delivery_available=true;
  const requested=[];
  t.mock.method(globalThis,'fetch',async url=>{
    requested.push(url);return url==='/status'?{ok:true,json:async()=>status}:{ok:false};
  });
  await assert.rejects(loadOptionalRadarDelivery('/status','/model-feed','TEST_ONLY_NOT_REAL'),/RADAR_UNAVAILABLE/);
  assert.deepEqual(requested,['/status','/model-feed']);
});
test('Extreme equals actual same-day event; active state is independent',()=>{
  for(const [score,level,b,t] of [[0,'Extreme Low',true,false],[19,'Extreme Low',true,false],[80,'Extreme High',false,true],[100,'Extreme High',false,true],[20,'Low',false,false],[50,'Neutral',false,false],[79,'High',false,false]]) {
    assert.equal(validateRadarDelivery(fixture(score,level,b,t)).gauge.score,score);
  }
  assert.throws(()=>validateRadarDelivery(fixture(19,'Extreme Low')));
  assert.throws(()=>validateRadarDelivery(fixture(80,'Extreme High')));
  assert.throws(()=>validateRadarDelivery(fixture(50,'Neutral',true,false)));
});
test('conflicting issued signals have no scalar',()=>{
  assert.equal(validateRadarDelivery(fixture(null,'CONFLICT',true,true)).gauge.score,null);
  assert.throws(()=>validateRadarDelivery(fixture(50,'Neutral',true,true)));
});
test('missing or malformed input is never filled with neutral',()=>{
  const value=fixture(null,'UNAVAILABLE');
  assert.equal(validateRadarDelivery(value).gauge.score,null);
  delete value.inputs.cnn_rank;
  assert.throws(()=>validateRadarDelivery(value));
  const bad=fixture();bad.scores.bottom=NaN;
  assert.throws(()=>validateRadarDelivery(bad));
  assert.throws(()=>validateRadarDelivery({...fixture(),model_version:'0'.repeat(64)}));
});

test('optional Radar envelope rejects plaintext, altered KDF and extra keys',async()=>{
  for(const value of [fixture(),{envelope_version:'market_radar_encrypted_v1',iterations:1},
    {envelope_version:'market_radar_encrypted_v1',algorithm:'AES-256-GCM',kdf:'PBKDF2-SHA256',iterations:600000,raw:'forbidden'}]) {
    await assert.rejects(()=>decryptRadarEnvelope(value,'TEST_ONLY_PASSWORD'));
  }
});

test('Radar authenticates ciphertext, password and payload digest',async()=>{
  const passphrase='TEST_ONLY_NOT_A_REAL_PASSWORD';
  const payload=fixture();const plaintext=Buffer.from(JSON.stringify(payload));
  const salt=randomBytes(16),iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',pbkdf2Sync(passphrase,salt,600000,32,'sha256'),iv);
  cipher.setAAD(Buffer.from('market_radar_v1'));
  const ciphertext=Buffer.concat([cipher.update(plaintext),cipher.final(),cipher.getAuthTag()]);
  const envelope={envelope_version:'market_radar_encrypted_v1',algorithm:'AES-256-GCM',kdf:'PBKDF2-SHA256',iterations:600000,
    salt:salt.toString('base64'),iv:iv.toString('base64'),ciphertext:ciphertext.toString('base64'),payload_hash:createHash('sha256').update(plaintext).digest('hex')};
  assert.deepEqual(await decryptRadarEnvelope(envelope,passphrase),payload);
  await assert.rejects(()=>decryptRadarEnvelope(envelope,'TEST_ONLY_WRONG_PASSWORD'));
  await assert.rejects(()=>decryptRadarEnvelope({...envelope,payload_hash:'0'.repeat(64)},passphrase));
  ciphertext[0]^=1;
  await assert.rejects(()=>decryptRadarEnvelope({...envelope,ciphertext:ciphertext.toString('base64')},passphrase));
});


test('v3 keeps a scalar for weak and strong mixed context and reserves conflict for both final alerts',()=>{
  for(const [b,t,score] of [[.001,.002,50],[.5,.5,50],[1,1,50],[.5,.501,50],[.501,.5,50],[.9,.1,26],[.1,.9,74]]) {
    const v=dailyFixture(false,false,true);v.gauge.score=score;v.gauge.level=score<40?'Low':score<60?'Neutral':'High';v.gauge.mixed_strength=Math.min(b,t);
    for(const [side,u] of [['bottom',b],['top',t]]) {
      const r=SIGNAL_REFERENCES['2026'][side],s=r.q50+u*(r.q90-r.q50);v.scores[side]=s;
      Object.assign(v.gauge.normalization[side],{native_score:s,proximity:u,conditional_score:Math.max(20,Math.min(79,Math.floor(50+(side==='bottom'?-30:30)*u+.5+1e-12)))});
      v.native_details[side].above_threshold=s>=r.q90;
    }
    assert.equal(validateRadarDelivery(v).gauge.score,score);
    const hidden=structuredClone(v);hidden.gauge.score=null;hidden.gauge.level='CONFLICT';assert.throws(()=>validateRadarDelivery(hidden));
  }
  const legacy=dailyFixture(false,false,true);legacy.gauge.presentation_version='marketradar-signal-distance-v2';legacy.gauge.score=null;legacy.gauge.level='CONFLICT';
  assert.equal(validateRadarDelivery(legacy),legacy); // immutable historical v2 envelopes remain readable
});


test('missing VIX rank makes calculation unavailable even when other scalar inputs are present',()=>{
  const v=unavailableDailyFixture();v.inputs.cnn_rank=.5;v.input_positions.vix_rank=null;
  assert.equal(validateRadarDelivery(v),v);
  v.input_positions.vix_rank=.5;assert.throws(()=>validateRadarDelivery(v));
});

test('dial endpoints and every band boundary have one accurate needle; unavailable has none',async()=>{
  const server=await createRadarTestServer();
  try {
    const {MarketGauge}=await server.ssrLoadModule('/src/features/radar/MarketGauge.jsx');
    const {createElement}=await import('react');
    const {renderToStaticMarkup}=await import('react-dom/server');
    for(const score of [0,19,20,39,40,59,60,79,80,100]) {
      const html=renderToStaticMarkup(createElement(MarketGauge,{score,level:'TEST_ONLY'}));
      assert.match(html,new RegExp(`aria-valuenow="${score}"`));
      assert.equal((html.match(/radar-dial-band is-current/g)||[]).length,1);
      assert.ok(html.includes(`rotate(${score*1.8-90}deg)`));
    }
    for(const score of [null,undefined,NaN,-1,101,19.5]) {
      const html=renderToStaticMarkup(createElement(MarketGauge,{score}));
      assert.doesNotMatch(html,/aria-valuenow|radar-dial-needle|is-current/);
    }
  } finally {await server.close();}
});

test('redesigned information hierarchy preserves conflict, stale, missing and raw-input distinctions',async()=>{
  const server=await createRadarTestServer();
  try {
    const {RadarView}=await server.ssrLoadModule('/src/features/radar/RadarView.jsx');
    const {createElement}=await import('react');
    const {renderToStaticMarkup}=await import('react-dom/server');
    const render=value=>renderToStaticMarkup(createElement(RadarView,{delivery:value}));
    const mixed=dailyFixture(false,false,true),before=structuredClone(mixed);
    const html=render(mixed);
    assert.match(html,/aria-valuenow="50"/);
    assert.match(html,/중립 구간<\/strong>/);
    assert.doesNotMatch(html,/DATED_OBSERVATION|MIXED_DIRECTIONAL_CONTEXT|자료 상태 \/ 표시 사유/);
    assert.match(html,/저점·고점 지표가 모두 강/);
    assert.match(html,/RSI \(14\)/);
    assert.ok(html.indexOf('시장 전환 지수')<html.indexOf('저점·고점 경보'));
    assert.ok(html.indexOf('>구성 지표</h2>')<html.indexOf('>보조 지표</h2>'));
    assert.match(html,/>보조 지표<\/h2>/);assert.match(html,/>구성 지표<\/h2>/);
    assert.doesNotMatch(html,/시장 보조 지표|시장 전환 구성 지표/);
    assert.doesNotMatch(html,/radar-input-meaning|낮을수록|음수일 때/);
    assert.match(html,/최근 20거래일 변동성의 과거 순위/);
    assert.match(html,/시장 구간을 보여 주는 100점 지표/);
    assert.match(html,/점수 \/ 경보 기준 점수/);assert.match(html,/저점 공포 지표/);
    assert.equal((html.match(/class="radar-threshold-track"/g)||[]).length,2);
    for(const side of ['bottom','top']) {
      assert.ok(html.includes(`aria-valuenow="${mixed.scores[side]}"`));
      assert.ok(html.includes(`left:${mixed.native_details[side].threshold*100}%`));
    }
    assert.deepEqual(mixed,before);
    const retainedMixed=renderToStaticMarkup(createElement(RadarView,{delivery:mixed,status:null}));
    assert.match(retainedMixed,/<summary>거래일별 관측 기록/);assert.match(retainedMixed,/저점·고점 지표가 모두 강/);
    assert.doesNotMatch(retainedMixed,/radar-dial-needle|radar-headline is-normal|role="alert"/);
    const activeHtml=render(dailyFixture(true,false));
    assert.equal((activeHtml.match(/role="alert"/g)||[]).length,1);
    assert.match(activeHtml,/radar-alert-outcome is-issued/);
    assert.match(activeHtml,/radar-headline is-alert/);
    assert.match(html,/radar-headline is-normal/);
    const sourceTransitionHold=dailyFixture();
    sourceTransitionHold.timing.eligible=false;
    sourceTransitionHold.timing.reason='SOURCE_TRANSITION_LATE_OBSERVATION';
    for(const side of ['bottom','top'])sourceTransitionHold.native_details[side].block_reasons=['SOURCE_TRANSITION_LATE_OBSERVATION'];
    const hiddenStatusHtml=render(sourceTransitionHold);
    assert.doesNotMatch(hiddenStatusHtml,/SOURCE_TRANSITION_LATE_OBSERVATION|추가 확인 필요|마감 충족|차단 없음|경보 제한/);
    const timingOnlyHold=structuredClone(sourceTransitionHold);
    for(const side of ['bottom','top'])timingOnlyHold.native_details[side].block_reasons=['BELOW_Q90'];
    assert.doesNotMatch(render(timingOnlyHold),/경보 제한/);
    const firstInput=html.slice(html.indexOf('data-input="cnn_rank"'));
    assert.ok(firstInput.indexOf('radar-input-label')<firstInput.indexOf('radar-card-value'));
    assert.ok(firstInput.indexOf('radar-card-value')<firstInput.indexOf('radar-input-position'));
    assert.doesNotMatch(firstInput,/radar-input-meaning/);
    assert.doesNotMatch(html,/radar-reference-rank/);
    const stale=dailyFixture(true,false);stale.gauge.data_status='DATED_STALE_OBSERVATION';
    stale.observation.expected_session='2026-03-13';stale.observation.latest_session_input_missing=['VIX'];
    const staleHtml=render(stale);assert.doesNotMatch(staleHtml,/role="alert"/);
    assert.match(staleHtml,/03.12 Data/);assert.match(staleHtml,/거래일별 관측 기록/);assert.match(staleHtml,/2026-03-12 · 19 \/100 · 저점 경보/);assert.doesNotMatch(staleHtml,/radar-dial-needle|radar-headline is-normal|경보 없음/);
    Object.assign(stale.observation,{latest_session_input_missing:[],collection_status:'FAILED_RETAINED_DATED',
      failure_code:'SOURCE_FETCH_FAILED',last_attempt_at_utc:new Date().toISOString()});
    const failedHtml=render(stale);
    assert.match(failedHtml,/03.12 Data/);
    assert.doesNotMatch(failedHtml,/일부 미확보/);
    for(const v of [null,unavailableDailyFixture(),dailyFixture(true,true)]) {
      const output=render(v);assert.doesNotMatch(output,/class="radar-dial-needle"/);
      if(!v||v.gauge.level==='UNAVAILABLE')assert.doesNotMatch(output,/>제한 없음<|>유지 중<|radar-threshold-track/);
    }
  } finally {await server.close();}
});


test('Overview score uses the Radar contract and preserves invalid, stale, mixed and conflicting states',async()=>{
  const server=await createRadarTestServer();
  try {
    const {RadarSummary}=await server.ssrLoadModule('/src/features/radar/RadarSummary.jsx');
    const {createElement}=await import('react');
    const {renderToStaticMarkup}=await import('react-dom/server');
    const render=value=>renderToStaticMarkup(createElement(RadarSummary,{delivery:value}));
    for(const args of [[false,false],[true,false],[false,true],[false,false,true]]) {
      const v=dailyFixture(...args),before=structuredClone(v),html=render(v);
      assert.ok(html.includes(`<strong>${v.gauge.score}</strong>`));
      assert.match(html,/03.12 Data/);
      assert.deepEqual(v,before);
      assert.match(html,args[0]||args[1]?/radar-headline is-alert/:/radar-headline is-normal/);
      if(!args[0]&&!args[1]&&!args[2])assert.match(html,/중립 구간<\/strong>/);
      assert.match(html,/시장 전환 지수 보기/);
      if(args[2])assert.match(html,/저점·고점 지표가 모두 강/);
    }
    const both=render(dailyFixture(true,true));
    assert.match(both,/저점·고점 경보 동시 발생/);assert.match(both,/<strong>—<\/strong>/);
    const invalid=dailyFixture(true,false);invalid.scores.bottom=0;
    for(const v of [null,{},invalid,unavailableDailyFixture()]) {
      const html=render(v);assert.doesNotMatch(html,/경보 없음|미계산|lucide-triangle-alert/);
      assert.match(html,/<strong>—<\/strong>/);assert.match(html,/radar-headline is-unavailable/);assert.doesNotMatch(html,/radar-headline is-alert|Neutral|Extreme Low|NaN/);
    }
    const stale=dailyFixture(true,false);stale.gauge.data_status='DATED_STALE_OBSERVATION';
    Object.assign(stale.observation,{expected_session:'2026-03-13',latest_session_input_missing:['VIX']});
    const html=render(stale);assert.doesNotMatch(html,/갱신 지연/);
    assert.doesNotMatch(html,/저점 경보|경보 없음|radar-headline is-normal/);assert.match(html,/03.12 Data/);assert.match(html,/<strong>—<\/strong>/);
    assert.doesNotMatch(html,/미확보|갱신 지연|자료 상태 미확인/);
    assert.doesNotMatch(html,/03.12 Updated/);
    assert.doesNotMatch(html,/S&amp;P500은 현재|radar-headline is-alert/);
  } finally {await server.close();}
});

test('explicit stale engine status dates both entry points without rewriting the packet',async()=>{
  const packet=dailyFixture(),before=structuredClone(packet);
  const status={...unavailableEngineStatus(),status:'DATED',source_session:packet.session,
    expected_session:packet.session,input_admitted_at_utc:'2026-03-13T10:00:00Z',
    model_computed_at_utc:'2026-03-13T10:01:00Z',latest_attempt_at_utc:'2026-03-13T10:02:00Z',
    next_scheduled_at_utc:'2026-03-13T12:40:00Z',feed_cipher_sha256:'a'.repeat(64),engine_result_id:'b'.repeat(64)};
  assert.equal(radarPresentation(packet,status,Date.parse('2026-03-13T10:05:00Z')).stale,false);
  assert.equal(radarPresentation(packet,status,Date.parse('2026-03-13T14:41:00Z')).stale,false);
  assert.equal(radarPresentation(packet,{...status,status:'FAILED'},Date.parse('2026-03-13T10:05:00Z')).failed,true);
  assert.equal(radarPresentation(packet,null).notice,null);
  const retained=radarPresentation(packet,null);
  assert.equal(retained.displayScore,null);assert.equal(retained.headline,'시장 지수를 표시할 수 없습니다');assert.equal(retained.eventKind,'unavailable');
  assert.equal(retained.data.gauge.score,50);assert.equal(retained.data.session,'2026-03-12');
  status.status='STALE';
  const server=await createRadarTestServer();
  try {
    const {RadarSummary}=await server.ssrLoadModule('/src/features/radar/RadarSummary.jsx');
    const {RadarView}=await server.ssrLoadModule('/src/features/radar/RadarView.jsx');
    const {createElement}=await import('react');
    const {renderToStaticMarkup}=await import('react-dom/server');
    for(const Component of [RadarSummary,RadarView]){
      const html=renderToStaticMarkup(createElement(Component,{delivery:packet,status}));
      assert.match(html,/03.12 Data/);
      assert.doesNotMatch(html,/lucide-bell-off|radar-headline is-normal|radar-dial-needle|경보 없음/);
      assert.doesNotMatch(html,/lucide-triangle-alert/);
      assert.doesNotMatch(html,/갱신 지연|이전 점수 유지|일일 갱신·자료 상태|경보 제한|보류|미계산|S&amp;P500/);
      assert.doesNotMatch(html,/S&amp;P500은 현재/);
    }
    assert.deepEqual(packet,before);
  } finally {await server.close();}
});

test('concise provenance keeps four distinct clocks without promoting retained data',()=>{
  const packet=dailyFixture(),status={...unavailableEngineStatus(),status:'DATED',source_session:packet.session,expected_session:packet.session,
    input_admitted_at_utc:'2026-03-13T10:00:00Z',model_computed_at_utc:'2026-03-13T10:01:00Z',latest_attempt_at_utc:'2026-03-13T10:02:00Z',
    next_scheduled_at_utc:'2026-03-13T12:40:00Z',feed_cipher_sha256:'a'.repeat(64),engine_result_id:'b'.repeat(64),
    built_at_utc:'2026-03-13T10:03:00Z',published_at_utc:'2026-03-13T10:04:00Z',publication_receipt_result_id:'b'.repeat(64)};
  const original=structuredClone({packet,status});
  const presentation=radarPresentation(packet,status,Date.parse('2026-03-13T15:00:00Z'));
  assert.deepEqual(presentation.clocks,{admitted:packet.observation.first_seen_at_utc,computed:packet.observation.computed_at_utc,built:status.built_at_utc,published:status.published_at_utc});
  assert.equal(presentation.displayScore,50);
  const mismatch=radarPresentation(packet,{...status,source_session:'2026-03-11',expected_session:'2026-03-11'},Date.parse('2026-03-13T15:00:00Z'));
  assert.equal(mismatch.clocks.built,null);assert.equal(mismatch.clocks.published,null);
  assert.deepEqual({packet,status},original);
});


test('one complete status/feed retry recovers a rolling deployment and stays fail-closed',async(t)=>{
  const passphrase='TEST_ONLY_RETRY',packet=dailyFixture(),plain=Buffer.from(JSON.stringify(packet));
  const salt=randomBytes(16),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',pbkdf2Sync(passphrase,salt,600000,32,'sha256'),iv);
  cipher.setAAD(Buffer.from('market_radar_v1'));
  const ciphertext=Buffer.concat([cipher.update(plain),cipher.final(),cipher.getAuthTag()]);
  const body=JSON.stringify({envelope_version:'market_radar_encrypted_v1',algorithm:'AES-256-GCM',kdf:'PBKDF2-SHA256',iterations:600000,salt:salt.toString('base64'),iv:iv.toString('base64'),ciphertext:ciphertext.toString('base64'),payload_hash:createHash('sha256').update(plain).digest('hex')});
  const status={...unavailableEngineStatus(),status:'DATED',source_session:packet.session,expected_session:packet.session,
    input_admitted_at_utc:'2026-03-13T10:00:00Z',model_computed_at_utc:'2026-03-13T10:01:00Z',latest_attempt_at_utc:'2026-03-13T10:02:00Z',
    next_scheduled_at_utc:'2026-03-13T12:40:00Z',engine_result_id:'a'.repeat(64),feed_cipher_sha256:createHash('sha256').update(body).digest('hex')};
  let calls=[],published=[],mode='recover';
  t.mock.method(globalThis,'fetch',async url=>{calls.push(url);return url==='/status'?{ok:true,json:async()=>({...status,feed_cipher_sha256:mode==='mismatch'||calls.length===1?'b'.repeat(64):status.feed_cipher_sha256})}:{ok:true,arrayBuffer:async()=>new TextEncoder().encode(body).buffer};});
  assert.deepEqual(await loadOptionalRadarDelivery('/status','/feed',passphrase,undefined,v=>published.push(v)),packet);
  assert.deepEqual(calls,['/status','/feed','/status','/feed']);assert.equal(published.length,1);assert.deepEqual(published[0],status);
  calls=[];published=[];mode='mismatch';
  await assert.rejects(loadOptionalRadarDelivery('/status','/feed',passphrase,undefined,v=>published.push(v)),/FEED_STATUS_BINDING_MISMATCH/);
  assert.equal(calls.length,4);assert.equal(published.length,0);
  const legacy={...legacyObservationStatusFixture(),score_delivery_available:true};
  for(const retryStatus of [legacy,{...legacy,score_delivery_available:false},unavailableEngineStatus(),null]) {
    calls=[];published=[];
    t.mock.method(globalThis,'fetch',async url=>{
      calls.push(url);
      if(url==='/status')return calls.length===1?{ok:true,json:async()=>({...status,feed_cipher_sha256:'b'.repeat(64)})}:{ok:retryStatus!==null,json:async()=>retryStatus};
      return {ok:true,arrayBuffer:async()=>new TextEncoder().encode(body).buffer,json:async()=>JSON.parse(body)};
    });
    await assert.rejects(loadOptionalRadarDelivery('/status','/feed',passphrase,undefined,v=>published.push(v)),/FEED_STATUS_BINDING_REQUIRED/);
    assert.deepEqual(calls,['/status','/feed','/status']);assert.equal(published.length,0);
  }
  t.mock.method(globalThis,'fetch',async url=>{calls.push(url);return url==='/status'?{ok:true,json:async()=>status}:{ok:true,arrayBuffer:async()=>new TextEncoder().encode(body).buffer};});
  calls=['baseline'];mode='auth';
  await assert.rejects(loadOptionalRadarDelivery('/status','/feed','WRONG_TEST_ONLY'));
  assert.equal(calls.length,3);
});

test('authenticated retained failure keeps its complete dated result without new live alerts',async()=>{
  const packet=dailyFixture(true,false);packet.gauge.data_status='DATED_STALE_OBSERVATION';
  Object.assign(packet.observation,{expected_session:'2026-03-13',latest_session_input_missing:[],collection_status:'FAILED_RETAINED_DATED',failure_code:'SOURCE_FETCH_FAILED',last_attempt_at_utc:'2026-03-13T10:05:00Z'});
  validateRadarDelivery(packet);
  const status={...unavailableEngineStatus(),status:'FAILED',source_session:packet.session,expected_session:'2026-03-13',input_admitted_at_utc:'2026-03-13T10:00:00Z',model_computed_at_utc:'2026-03-13T10:01:00Z',latest_attempt_at_utc:'2026-03-13T10:05:00Z',next_scheduled_at_utc:'2026-03-13T12:40:00Z',engine_result_id:'a'.repeat(64),feed_cipher_sha256:'b'.repeat(64),failure_code:'SOURCE_FETCH_FAILED'};
  const before=structuredClone(packet),now=Date.parse('2026-03-13T16:00:00Z');
  const p=radarPresentation(packet,status,now);assert.equal(p.displayScore,19);assert.equal(p.eventKind,'bottom');assert.equal(p.headline,'저점 경보 발생');assert.equal(p.stale,true);assert.equal(p.displayUnavailable,false);
  for(const badStatus of [null,{...status,status:'UNAVAILABLE'},{...status,source_session:'2026-03-11'},{...status,model_computed_at_utc:'2026-03-14T10:00:00Z'}])assert.equal(radarPresentation(packet,badStatus,now).displayScore,null);
  assert.equal(radarPresentation({...packet,gauge:{...packet.gauge,score:NaN}},status,now).displayScore,null);
  const server=await createRadarTestServer();
  try {
    const {createElement}=await import('react'),{renderToStaticMarkup}=await import('react-dom/server');
    const {RadarView}=await server.ssrLoadModule('/src/features/radar/RadarView.jsx');
    const html=renderToStaticMarkup(createElement(RadarView,{delivery:packet,status}));
    assert.match(html,/19/);assert.match(html,/03.12 Data/);assert.match(html,/radar-threshold-track/);assert.match(html,/저점 경보 발생/);assert.doesNotMatch(html,/role="alert"|갱신 실패|갱신 지연/);
    const {RadarSummary}=await server.ssrLoadModule('/src/features/radar/RadarSummary.jsx');
    const mixed=dailyFixture(false,false,true);Object.assign(mixed.observation,packet.observation);mixed.gauge.data_status='DATED_STALE_OBSERVATION';
    const summary=renderToStaticMarkup(createElement(RadarSummary,{delivery:mixed,status}));
    assert.match(summary,/저점·고점 지표가 모두 강/);assert.match(summary,/>50<\/strong>/);

  }finally{await server.close();}
  assert.deepEqual(packet,before);
});

test('Radar update is the bound successful refresh KST date, including verified no-ops',async()=>{
  const packet=dailyFixture(),status={...unavailableEngineStatus(),status:'DATED',source_session:packet.session,expected_session:packet.session,
    input_admitted_at_utc:'2026-03-13T10:00:00Z',model_computed_at_utc:'2026-03-13T10:01:00Z',latest_attempt_at_utc:'2026-03-13T10:02:00Z',
    next_scheduled_at_utc:'2026-03-13T12:40:00Z',feed_cipher_sha256:'a'.repeat(64),engine_result_id:'b'.repeat(64),
    built_at_utc:'2026-03-13T14:58:00Z',published_at_utc:'2026-03-13T14:59:59Z',publication_receipt_result_id:'b'.repeat(64),publication_deployment_id:123};
  const receipt={completed_at_utc:'2026-03-13T14:59:59Z',engine_result_id:status.engine_result_id,feed_cipher_sha256:status.feed_cipher_sha256,outcome:'PUBLISHED'};
  status.last_successful_refresh=receipt;
  const now=Date.parse('2026-10-13T00:00:00Z'),before=structuredClone({packet,status});
  const withReceipt=change=>({...status,last_successful_refresh:{...receipt,...change}});
  assert.equal(radarPresentation(packet,status,now).updateDate,'2026-03-13');
  const midnight=withReceipt({completed_at_utc:'2026-03-13T15:00:00Z',outcome:'SKIPPED_COMPLETE_SESSION'});
  assert.equal(radarPresentation(packet,midnight,now).updateDate,'2026-03-14');
  const october=withReceipt({completed_at_utc:'2026-10-10T15:57:02Z'});
  assert.equal(radarPresentation(packet,october,now).updateDate,'2026-10-11');
  assert.equal(radarPresentation(packet,{...october,built_at_utc:'2026-10-12T17:44:00Z',published_at_utc:'2026-10-12T17:44:30Z',latest_attempt_at_utc:'2026-10-12T17:43:00Z'},now).updateDate,'2026-10-11');
  const legacy={...status};delete legacy.last_successful_refresh;
  assert.equal(radarPresentation(packet,legacy,now).updateDate,'2026-03-13');
  assert.equal(radarPresentation(packet,{...legacy,published_at_utc:'2026-10-10T15:57:02Z'},now).updateDate,'2026-10-11');
  assert.equal(radarPresentation(packet,{...legacy,publication_deployment_id:null},now).updateDate,null);
  for(const invalid of [null,{...status,status:'FAILED'}, {...status,status:'UNAVAILABLE'},
    {...status,source_session:'2026-03-11',expected_session:'2026-03-11'},
    withReceipt({engine_result_id:'c'.repeat(64)}),withReceipt({feed_cipher_sha256:'c'.repeat(64)}),
    withReceipt({outcome:'FAILED'}),withReceipt({completed_at_utc:'2027-01-01T00:00:00Z'}),
    withReceipt({completed_at_utc:'2026-03-12T00:00:00Z'})])assert.equal(radarPresentation(packet,invalid,now).updateDate,null);
  assert.equal(radarPresentation({...packet,gauge:{...packet.gauge,score:NaN}},status,now).updateDate,null);
  const retained=structuredClone(packet);retained.gauge.data_status='DATED_STALE_OBSERVATION';
  Object.assign(retained.observation,{expected_session:'2026-03-13',latest_session_input_missing:[],collection_status:'FAILED_RETAINED_DATED',failure_code:'SOURCE_FETCH_FAILED',last_attempt_at_utc:'2026-03-13T10:05:00Z'});
  assert.equal(radarPresentation(retained,{...midnight,status:'FAILED',failure_code:'SOURCE_FETCH_FAILED'},now).updateDate,null);
  const server=await createRadarTestServer();
  try {
    const {createElement}=await import('react'),{renderToStaticMarkup}=await import('react-dom/server');
    const {RadarSummary}=await server.ssrLoadModule('/src/features/radar/RadarSummary.jsx');
    const {RadarView}=await server.ssrLoadModule('/src/features/radar/RadarView.jsx');
    for(const Component of [RadarSummary,RadarView]){
      const html=renderToStaticMarkup(createElement(Component,{delivery:packet,status:midnight}));
      assert.match(html,/dateTime="2026-03-12">03.12 Data/);
      const failed=renderToStaticMarkup(createElement(Component,{delivery:retained,status:{...midnight,status:'FAILED'}}));
      assert.match(failed,/03.12 Data/);
      const unverified=renderToStaticMarkup(createElement(Component,{delivery:packet,status:withReceipt({engine_result_id:'c'.repeat(64)})}));
      assert.match(unverified,/03.12 Data/);assert.doesNotMatch(unverified,/03.12 Updated|03.13 Updated/);
    }
  }finally{await server.close();}
  assert.deepEqual({packet,status},before);
});

test('verified prior-session computation remains visible while newer session inputs are pending',async()=>{
  const packet=dailyFixture(true,false),status={...unavailableEngineStatus(),status:'STALE',source_session:packet.session,expected_session:'2026-03-13',
    input_admitted_at_utc:'2026-03-13T10:00:00Z',model_computed_at_utc:'2026-03-13T10:00:00Z',latest_attempt_at_utc:'2026-03-13T21:00:00Z',
    next_scheduled_at_utc:'2026-03-14T10:17:00Z',feed_cipher_sha256:'a'.repeat(64),engine_result_id:'b'.repeat(64),failure_code:null};
  const now=Date.parse('2026-03-13T22:00:00Z'),before=structuredClone({packet,status});
  const shown=radarPresentation(packet,status,now);
  assert.equal(shown.displayScore,19);assert.equal(shown.retainedScore,true);assert.equal(shown.stale,true);
  assert.equal(shown.eventKind,'bottom');assert.equal(shown.headline,'저점 경보 발생');assert.equal(shown.updateDate,null);assert.equal(shown.sourceDate,packet.session);
  for(const patch of [{source_session:'2026-03-11'},{expected_session:packet.session},{failure_code:'SOURCE_FETCH_FAILED'},
    {status:'UNAVAILABLE'},{model_computed_at_utc:'2026-03-14T10:00:00Z',latest_attempt_at_utc:'2026-03-14T10:01:00Z'},
    {input_admitted_at_utc:'2026-03-14T09:59:00Z',model_computed_at_utc:'2026-03-14T10:00:00Z',latest_attempt_at_utc:'2026-03-14T10:01:00Z'}])
    assert.equal(radarPresentation(packet,{...status,...patch},now).displayScore,null);
  assert.equal(radarPresentation({...packet,gauge:{...packet.gauge,score:NaN}},status,now).displayScore,null);
  const server=await createRadarTestServer();
  try{
    const {createElement}=await import('react'),{renderToStaticMarkup}=await import('react-dom/server');
    const {RadarSummary}=await server.ssrLoadModule('/src/features/radar/RadarSummary.jsx'),{RadarView}=await server.ssrLoadModule('/src/features/radar/RadarView.jsx');
    for(const Component of [RadarSummary,RadarView]){
      const html=renderToStaticMarkup(createElement(Component,{delivery:packet,status}));
      assert.match(html,/>19<|>19<span/);assert.match(html,/03.12 Data/);
      assert.match(html,/저점 경보 발생/);assert.doesNotMatch(html,/role="alert"|갱신 실패|갱신 지연/);
    }
    const mixed=dailyFixture(false,false,true);
    const html=renderToStaticMarkup(createElement(RadarSummary,{delivery:mixed,status}));
    assert.match(html,/>50<\/strong>/);assert.match(html,/저점·고점 지표가 모두 강/);
  }finally{await server.close();}
  assert.deepEqual({packet,status},before);
});

test('audit-only retained values keep the original verified refresh date and dated signals',()=>{
  const packet=dailyFixture(true,false),status={...unavailableEngineStatus(),status:'STALE',source_session:packet.session,expected_session:'2026-03-13',
    input_admitted_at_utc:'2026-03-13T10:00:00Z',model_computed_at_utc:'2026-03-13T10:00:00Z',latest_attempt_at_utc:'2026-03-13T21:00:00Z',
    next_scheduled_at_utc:'2026-03-14T10:17:00Z',feed_cipher_sha256:'a'.repeat(64),engine_result_id:'b'.repeat(64),failure_code:null,
    last_successful_refresh:{completed_at_utc:'2026-03-13T14:59:59Z',engine_result_id:'c'.repeat(64),feed_cipher_sha256:'a'.repeat(64),outcome:'PUBLISHED'}};
  const before=structuredClone({packet,status}),now=Date.parse('2026-03-13T22:00:00Z');
  const p=radarPresentation(packet,status,now);
  assert.equal(p.displayScore,19);assert.equal(p.updateDate,'2026-03-13');assert.equal(p.eventKind,'bottom');assert.equal(p.stale,true);
  assert.equal(radarPresentation(packet,{...status,built_at_utc:'2026-03-13T22:00:00Z'},now).updateDate,'2026-03-13');
  assert.equal(radarPresentation(packet,status,Date.parse('2026-03-13T14:00:00Z')).updateDate,null);
  for(const patch of [{status:'FAILED'},{feed_cipher_sha256:'d'.repeat(64)},{source_session:'2026-03-11'},
    {latest_attempt_at_utc:'2026-03-13T14:00:00Z'}])assert.equal(radarPresentation(packet,{...status,...patch},now).updateDate,null);
  assert.deepEqual({packet,status},before);
});

test('success, repeated failures and recovery preserve the complete dated product result',async()=>{
  const packet=dailyFixture(true,false),now=Date.parse('2026-03-17T12:00:00Z');
  const success={...unavailableEngineStatus(),status:'DATED',source_session:packet.session,expected_session:packet.session,
    input_admitted_at_utc:packet.observation.first_seen_at_utc,model_computed_at_utc:packet.observation.computed_at_utc,
    latest_attempt_at_utc:'2026-03-13T10:05:00Z',next_scheduled_at_utc:'2026-03-14T10:17:00Z',
    feed_cipher_sha256:'a'.repeat(64),engine_result_id:'b'.repeat(64),failure_code:null,
    last_successful_refresh:{completed_at_utc:'2026-03-13T10:04:00Z',engine_result_id:'b'.repeat(64),feed_cipher_sha256:'a'.repeat(64),outcome:'PUBLISHED'}};
  const original=radarPresentation(packet,success,now),before=structuredClone(packet);
  for(const [attempt,id] of [['2026-03-14T11:00:00Z','c'],['2026-03-17T11:00:00Z','d']]) {
    const failed={...success,status:'FAILED',expected_session:'2026-03-16',latest_attempt_at_utc:attempt,engine_result_id:id.repeat(64),failure_code:'SOURCE_FETCH_FAILED'};
    const retained=radarPresentation(packet,failed,now);
    for(const key of ['displayScore','headline','eventKind','eventLabel','level','updateDate','displayUnavailable'])assert.deepEqual(retained[key],original[key],key);
    assert.equal(retained.notice,null);assert.equal(retained.retainedScore,true);
    for(const change of [{feed_cipher_sha256:'e'.repeat(64)},{model_computed_at_utc:'2026-03-14T10:00:00Z'},
      {last_successful_refresh:{...success.last_successful_refresh,completed_at_utc:'2026-03-18T00:00:00Z'}}]) {
      const invalid=radarPresentation(packet,{...failed,...change},now);assert.equal(invalid.displayScore,null);assert.equal(invalid.updateDate,null);
    }
    const server=await createRadarTestServer();
    try {
      const {createElement}=await import('react'),{renderToStaticMarkup}=await import('react-dom/server');
      const {RadarView}=await server.ssrLoadModule('/src/features/radar/RadarView.jsx');
      const html=renderToStaticMarkup(createElement(RadarView,{delivery:packet,status:failed}));
      assert.match(html,/03.12 Data/);assert.match(html,/저점 경보 발생/);assert.match(html,/radar-threshold-track/);assert.match(html,/유지 중/);
      assert.doesNotMatch(html,/role="alert"|갱신 실패|갱신 지연|미확보|SOURCE_FETCH_FAILED/);
    } finally {await server.close();}
  }
  assert.deepEqual(packet,before);
  const recovered={...success,latest_attempt_at_utc:'2026-03-17T11:00:00Z',last_successful_refresh:{...success.last_successful_refresh,completed_at_utc:'2026-03-17T10:04:00Z'}};
  assert.equal(radarPresentation(packet,recovered,now).updateDate,'2026-03-17');
});

test('provenance shows observation basis separately and describes a missed check without inventing failure',async()=>{
  const packet=dailyFixture(true,false),status={...unavailableEngineStatus(),status:'DATED',source_session:packet.session,expected_session:packet.session,
    input_admitted_at_utc:packet.observation.first_seen_at_utc,model_computed_at_utc:packet.observation.computed_at_utc,
    latest_attempt_at_utc:'2026-03-13T10:05:00Z',next_scheduled_at_utc:'2026-03-14T10:17:00Z',
    feed_cipher_sha256:'a'.repeat(64),engine_result_id:'b'.repeat(64),failure_code:null,
    last_successful_refresh:{completed_at_utc:'2026-03-13T10:04:00Z',engine_result_id:'b'.repeat(64),feed_cipher_sha256:'a'.repeat(64),outcome:'PUBLISHED'}};
  const before=structuredClone({packet,status});
  assert.equal(radarPresentation(packet,status,Date.parse('2026-03-14T10:16:59Z')).freshnessNote,null);
  const elapsed=radarPresentation(packet,status,Date.parse('2026-03-17T12:00:00Z'));
  assert.equal(elapsed.freshnessNote,'갱신 확인 대기');
  assert.equal(elapsed.basisDate,'2026-03-12');assert.equal(elapsed.updateDate,'2026-03-13');
  assert.equal(elapsed.failed,false);assert.equal(elapsed.stale,false);
  const failed={...status,status:'FAILED',expected_session:'2026-03-16',latest_attempt_at_utc:'2026-03-17T11:00:00Z',engine_result_id:'c'.repeat(64),failure_code:'SOURCE_FETCH_FAILED'};
  const shown=radarPresentation(packet,failed,Date.parse('2026-03-17T12:00:00Z'));
  assert.equal(shown.freshnessNote,'이전 자료 유지');assert.equal(shown.displayScore,elapsed.displayScore);
  assert.equal(radarPresentation(packet,{...failed,last_successful_refresh:{...failed.last_successful_refresh,feed_cipher_sha256:'d'.repeat(64)}}).freshnessNote,null);
  const server=await createRadarTestServer();
  try {
    const {createElement}=await import('react'),{renderToStaticMarkup}=await import('react-dom/server');
    const {RadarSummary}=await server.ssrLoadModule('/src/features/radar/RadarSummary.jsx');
    const {RadarView}=await server.ssrLoadModule('/src/features/radar/RadarView.jsx');
    for(const Component of [RadarSummary,RadarView]){
      const html=renderToStaticMarkup(createElement(Component,{delivery:packet,status:failed}));
      assert.match(html,/03.12 Data/);assert.doesNotMatch(html,/Updated|이전 자료 유지|radar-freshness-note/);
      assert.match(html,/관측 기준일/);assert.doesNotMatch(html,/마지막 갱신 확인일/);
      const header=html.slice(html.indexOf('class="radar-updated"')).split('</span>')[0];assert.equal((header.match(/<time /g)||[]).length,1);assert.doesNotMatch(html,/SOURCE_FETCH_FAILED|갱신 실패|갱신 지연|과거 기준일 발생/);
    }
  }finally{await server.close();}
  assert.deepEqual({packet,status},before);
});

test('one source-date badge omits the visible year and never substitutes refresh metadata',async()=>{
  const server=await createRadarTestServer();
  try{
    const {createElement}=await import('react'),{renderToStaticMarkup}=await import('react-dom/server');
    const {RadarUpdate}=await server.ssrLoadModule('/src/features/radar/RadarSummary.jsx');
    for(const year of ['2025','2026']){
      const html=renderToStaticMarkup(createElement(RadarUpdate,{basisDate:`${year}-11-02`,date:'2026-11-04',note:'갱신 확인 대기'}));
      assert.match(html,/>11\.02 Data<\/time>/);
      assert.match(html,new RegExp(`dateTime="${year}-11-02"`));
      assert.match(html,new RegExp(`title="미국 거래일 ${year}-11-02"`));
      assert.equal((html.match(/<time /g)||[]).length,1);
      assert.doesNotMatch(html,/Updated|2026\.11|2025\.11|갱신 확인|radar-refresh|radar-freshness-note/);
    }
    for(const props of [{date:'2026-11-04'},{basisDate:'2026-02-30',date:'2026-11-04'},{basisDate:'invalid'}]){
      const html=renderToStaticMarkup(createElement(RadarUpdate,props));
      assert.match(html,/class="radar-updated"/);assert.doesNotMatch(html,/<time|Updated|Data/);
    }
    const legacy=renderToStaticMarkup(createElement(RadarUpdate,{sourceDate:'2026-11-02',date:'2026-11-04'}));
    assert.match(legacy,/>11\.02 Data<\/time>/);assert.doesNotMatch(legacy,/11\.04/);
    const priority=renderToStaticMarkup(createElement(RadarUpdate,{basisDate:'2026-11-02',sourceDate:'2026-11-01'}));
    assert.match(priority,/>11\.02 Data<\/time>/);
  }finally{await server.close();}
});

// The optional comparison adds no fetches to the normal Radar route.
test('authenticated H25 companion round-trips separately from the legacy Radar feed',async()=>{
  const {readRadarReview}=await import('../src/features/radar/radar-review.js');
  const {createCipheriv,createHash,pbkdf2Sync,randomBytes}=await import('node:crypto');
  const {deflateSync}=await import('node:zlib');
  const pass='TEST_ONLY_H25_dashboard';
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  const seal=(plain,aad)=>{
    const salt=randomBytes(16),iv=randomBytes(12);
    const c=createCipheriv('aes-256-gcm',pbkdf2Sync(pass,salt,600000,32,'sha256'),iv);
    c.setAAD(Buffer.from(aad));
    const body=Buffer.concat([c.update(plain),c.final(),c.getAuthTag()]);
    return {salt:salt.toString('base64'),iv:iv.toString('base64'),ciphertext:body.toString('base64'),hash:hash(body)};
  };
  const packet=unavailableDailyFixture();
  function wrapBeta(p){
    const raw=Buffer.from(JSON.stringify(p)),b=seal(raw,'market_radar_v1');
    return Buffer.from(JSON.stringify({envelope_version:'market_radar_encrypted_v1',algorithm:'AES-256-GCM',
      kdf:'PBKDF2-SHA256',iterations:600000,salt:b.salt,iv:b.iv,ciphertext:b.ciphertext,payload_hash:hash(raw)}));
  }
  const beta=wrapBeta(packet);
  const reference='fa0397f88fab903eebbf28e945e129ba0f75a50545d2cf9e91d999509f556ed1';
  const model='H25_study_v7';
  const rows=Object.fromEntries(['top','bottom'].map(s=>[s,{score:packet.scores[s],threshold:SIGNAL_REFERENCES[packet.session.slice(0,4)][s].q90,emitted:false,active:false}]));
  const decision={session:packet.session,model,reference_sha256:reference,eligible:false,rows,
    gauge:{presentation_version:'h25-original-signal-distance-v1',reference_version:reference,score:null,level:'UNAVAILABLE'}};
  const wrap=(d,bytes=beta)=>{
    const body={schema:'h25_parallel_review_v1',model,reference_sha256:reference,beta_feed_sha256:hash(bytes),
      publication_performed:false,decisions:[d]};
    const c=seal(deflateSync(JSON.stringify(body)),'radar_receipt_journal_v1');
    return Buffer.from(JSON.stringify({schema:'radar_receipt_envelope_v1',salt:c.salt,nonce:c.iv,ciphertext:c.ciphertext,ciphertext_sha256:c.hash}));
  };
  const suffix=wrap(decision);
  assert.deepEqual(await readRadarReview(beta,pass),{beta:packet,h25:null});
  assert.deepEqual(await readRadarReview(beta,pass,suffix),{beta:packet,h25:decision});
  await assert.rejects(()=>readRadarReview(Buffer.concat([beta,Buffer.from(' ')]),pass,suffix),/LINEAGE/);
  await assert.rejects(()=>readRadarReview(beta,pass,wrap({...decision,model:'unknown'})),/DECISION/);
  const altered=structuredClone(decision);
  altered.rows.top.threshold+=0.01;
  await assert.rejects(()=>readRadarReview(beta,pass,wrap(altered)),/H25_ANNUAL_HEAD_MISMATCH/);
  await assert.rejects(()=>readRadarReview(beta,'TEST_ONLY_wrong',suffix));

  // A first side may already have normalized values when the other side is missing.
  for (const side of ['bottom','top']) {
    const missing=side==='bottom'?'top':'bottom';
    const live=dailyFixture();
    const details=structuredClone(live.gauge.normalization[side]);
    live.inputs.cnn_rank=null;
    live.scores[missing]=null;
    Object.assign(live.gauge,{score:null,level:'UNAVAILABLE',reason:'MISSING_REQUIRED_CONTEXT_INPUT',normalization:{}});
    const bound=wrapBeta(live);
    const valid=structuredClone(decision);
    valid.rows[side].score=live.scores[side];
    valid.gauge.normalization={[side]:details};
    const read=entry=>readRadarReview(bound,pass,wrap(entry,bound));
    assert.deepEqual((await read(valid)).h25,valid);
    for (const field of ['q50','q90']) {
      const copy=structuredClone(valid);
      copy.gauge.normalization[side][field]+=1e-10;
      if(field==='q90')copy.rows[side].threshold=copy.gauge.normalization[side].q90;
      await assert.rejects(read(copy),/H25_ANNUAL_HEAD_MISMATCH/);
    }
    const phantom=structuredClone(valid);
    phantom.gauge.normalization[missing]=details;
    await assert.rejects(read(phantom),/H25_REVIEW_DECISION_INVALID/);
  }
  // Neutral scores stay internally consistent even with a forged median or cut.
  const complete=dailyFixture();
  const full=structuredClone(decision);
  full.gauge={...complete.gauge,reference_version:reference,presentation_version:decision.gauge.presentation_version};
  for(const side of ['bottom','top'])full.rows[side].score=complete.scores[side];
  const bound=wrapBeta(complete);
  assert.equal((await readRadarReview(bound,pass,wrap(full,bound))).h25.gauge.score,50);
  for(const field of ['q50','q90']){
    const forged=structuredClone(full);
    forged.gauge.normalization.top[field]+=1e-10;
    if(field==='q90')forged.rows.top.threshold=forged.gauge.normalization.top.q90;
    await assert.rejects(readRadarReview(bound,pass,wrap(forged,bound)),/H25_ANNUAL_HEAD_MISMATCH/);
  }
});

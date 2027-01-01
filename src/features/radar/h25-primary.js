// SHA-256 of the four frozen big-endian float64 q50/q90 values for each reviewed year.
export const H25_MODEL = 'H25_study_v7';
export const H25_SCHEMA = 'h25_primary_delivery_v1';
export const H25_REFERENCE = 'fa0397f88fab903eebbf28e945e129ba0f75a50545d2cf9e91d999509f556ed1';
export const H25_POLICY = 'H25_CLOSE_PLUS_90_V1';
export const DAILY_POLICY = 'DAILY_NEXT_OPEN_MINUS_30M_V1';
export const DAILY_SCHEDULE = 'MON_SAT_1017_1240_UTC';
export const H25_SCHEDULE = 'XNYS_CLOSE_PLUS_57';
export const isH25Schedule = value => value === H25_SCHEDULE || value === 'XNYS_CLOSE_PLUS_60';
const pins = Object.freeze({
  "2027": "54dac9e3fa1a041bc369c4e0f47e18acd61371f3b7dc484076ef762a0eb1b29d",
  "2023": "147c036a737416f14cd768e7c7fbcaaaad386af3d473bf123b71ea47a67a5c89",
  "2024": "f9301da524fd191e4f7a2600fe1ef42d3af0dc6e9205b33634a8f057837a3ada",
  "2025": "16ac777c4d87037eae3f340b586b5f9455acc9c16d9762012960000fca73d787",
  "2026": "6f262bf7654e65e3e73cd0b7ea3bb66e1238557b41a85f0d53912e7eb7ab002f"
});
const sides = ['bottom', 'top'];
const exchangeTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});
function isSessionOpen(text) {
  const time = Date.parse(text);
  if (!Number.isFinite(time)) return false;
  const parts = Object.fromEntries(exchangeTime.formatToParts(time).map(p => [p.type,p.value]));
  return !['Sat','Sun'].includes(parts.weekday) && parts.hour === '09' && parts.minute === '30' && parts.second === '00';
}
function instant(value) {
  const match = typeof value==='string' && /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return null;
  const ms = Date.parse(match[1]+match[3]);
  return Number.isFinite(ms) ? BigInt(ms)*1000000n + BigInt((match[2]||'').padEnd(9,'0')) : null;
}
export function sameInstant(left,right) {
  const a=instant(left);
  return a!==null && a===instant(right);
}
const sha = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
export const isH25 = packet => packet?.schema_version === H25_SCHEMA && packet?.model_version === H25_MODEL;
export function modelLabel(packet) {
  if (!packet) return '모델 미확인';
  // Public branding is independent of the validated model identifier.
  return isH25(packet) ? 'Kairos 1' : 'Beta';
}

// Legacy partial comparisons carry both directional cuts even when no median is displayed.
const cutPins = Object.freeze({
  "2027": "71afc18e3f1fc6e036eb143129162996425aede7332098f6e35609004ef48623",
  "2023": "bcfe51e50e52ab91aa5780ef97fbb235512ca5de58a2bd541dac9da5c3d891ce",
  "2024": "cfb223c8d372d868c29f159700be2884b4c658e2b53df0db7cdcc28ef0506185",
  "2025": "1157556b797fa17eea03dbdeacefdd406fdf598d105cfb74cf77e26a56e2f144",
  "2026": "4062bbc48377cdbd9049d8b2290dcedf27390a20f4dab38ed5eab1780a540d4d"
});
// The same released float64 pairs as pins, hashed per side. A missing score can
// stop the producer after it has normalized the other side only.
const sidePins = Object.freeze({
  bottom: Object.freeze({
    "2027": "054341bfca61679eec333ed0a906a86a1b261f6c6756901533b5f38339494cb8",
    "2023": "5ff5a937fc015abd22b4d600bce1232926e8a907128d5c7253ec1f3799bc8623",
    "2024": "d6895bacc79b2b7f915078e9dc7ed732e2a612f3ca74e4c958f013314eb2c5a6",
    "2025": "8164baedc859ccf4569b1ff2b53c8705fc89cf2d2bc196aac6de9b639d7b29cb",
    "2026": "19acce4c2ba4fc90597f9123009eae14850ff3524163037cdfcc04c07f2129ef"
  }),
  top: Object.freeze({
    "2027": "4a163a93370b4f2fb80cdaa6ae109e0be4a64b5a2bd6abe91b0211054598da26",
    "2023": "d12f2b9fbdc897e8ff3b47c0db757afc4e64176ee1d0edb467b2955e6173e106",
    "2024": "1c91c65d14ab1513d3d2b47affaa8b573e161efb2d527684167b38c8c1cb3f1c",
    "2025": "c0233c6c417bbaf6558c9188a9af5b98f48266dd2c848fd88f8520c65c6409b5",
    "2026": "f1794e330922f55fa976858ac944ba1f1df5c43c76be927fd7ca7a2f5e23335a"
  })
});
async function authenticateValues(session, values, expected) {
  if (!values.every(Number.isFinite)) throw Error('H25_ANNUAL_HEAD_MISMATCH');
  const bytes = new ArrayBuffer(values.length * 8), view = new DataView(bytes);
  values.forEach((value, i) => view.setFloat64(i * 8, value, false));
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    n => n.toString(16).padStart(2,'0')).join('');
  if (hash !== expected[session.slice(0,4)]) throw Error('H25_ANNUAL_HEAD_MISMATCH');
}
export function authenticateQuantiles(session, heads) {
  return authenticateValues(session, sides.flatMap(s => [heads?.[s]?.q50, heads?.[s]?.q90]), pins);
}
export function authenticateAnnualHeads(packet) {
  return authenticateQuantiles(packet.session, packet.h25.heads);
}
export async function authenticateReviewCuts(session, rows, normalization) {
  await authenticateValues(session, sides.map(s => rows?.[s]?.threshold), cutPins);
  for (const side of sides) {
    const n = normalization?.[side];
    if (n !== undefined) await authenticateValues(session, [n?.q50, n?.q90], sidePins[side]);
  }
}

export function validatePrimary(value, fail) {
  const h = value.h25, o = value.observation, t = value.timing, year = value.session.slice(0,4);
  const regular = t?.policy === DAILY_POLICY;
  if (!h || !Object.hasOwn(pins,year)
      || (year==='2027' && h.annual_release_sha256!=='bad821545d378807c3942caeed5f40a3eb214dd69e31396b515da3554e429725') || h.reference_year !== Number(year) || h.reference_sha256 !== H25_REFERENCE
      || !sha(h.previous_decision_sha256) || !sha(h.decision_sha256) || !Number.isSafeInteger(h.session_index)
      || value.operating_model !== undefined || typeof t?.eligible !== 'boolean' || o?.policy !== t.policy
      || (!regular && (t.policy !== H25_POLICY || !t.eligible || t.reason !== 'WITHIN_H25_CLOSE_PLUS_90'
          || o.close90_eligible !== true || o.latest_session_input_missing?.length !== 0))) fail();
  const close = instant(o.source_market_close_utc), deadline = instant(t.deadline_utc);
  const start = instant(t.decision_at_utc), end = instant(o.computed_at_utc), cnn = instant(h.cnn_headline_at_utc);
  if ([close,deadline,start,end,cnn].some(at=>at===null)
      || o.source_market_close_utc.slice(0,10) !== value.session || start < close || end < start || cnn > instant(o.source_receipts.CNN.received_at_utc)) fail();
  const researchDeadline = close + 5400000000000n;
  if (regular) {
    const open = instant(h.next_session_open_utc), research = h.research_clock;
    const met = end <= researchDeadline && cnn >= close;
    if (open === null || !isSessionOpen(h.next_session_open_utc) || open % 1000000000n !== 0n || open <= close || open-close > 7n*86400000000000n || open-deadline !== 1800000000000n
        || research?.policy !== H25_POLICY || instant(research.deadline_utc) !== researchDeadline
        || research.clock_met !== met || o.close90_eligible !== met
        || (t.eligible ? (end > deadline || t.reason !== 'WITHIN_OPERATING_DEADLINE'
              || o.expected_session !== value.session || o.latest_session_input_missing?.length !== 0)
          : (!['LATE_RECEIPT_OR_DECISION','OBSERVATION_ONLY','SOURCE_REVISION_REQUIRES_REVIEW'].includes(t.reason)
             || t.reason === 'LATE_RECEIPT_OR_DECISION' && end <= deadline || value.events.bottom || value.events.top))) fail();
  } else if (deadline !== researchDeadline || end > deadline || cnn < close) fail();
  const times = ['CNN','SPY','VIX'].map(n => instant(o.source_receipts[n].received_at_utc));
  if (times.some(at => at===null || at < close || at > start) || times.reduce((a,b)=>a>b?a:b) !== instant(o.first_seen_at_utc)) fail();
  for (const side of sides) {
    const r = h.rows?.[side], ref = h.heads?.[side], d = value.native_details?.[side];
    if (!r || !d || !ref || !Number.isFinite(ref.q50) || !Number.isFinite(ref.q90)
        || ref.q50 < 0 || ref.q50 >= ref.q90 || ref.q90 >= 1 || r.threshold !== ref.q90 || d.threshold !== ref.q90
        || r.score !== value.scores[side] || r.active !== value.active[side] || r.emitted !== value.events[side]
        || !['factory_emitted','order_veto','pullback_pass','h14_emitted','h25_veto','shadow_new','hold','source_gap']
          .every(key => typeof r[key] === 'boolean')
        || ![r.used_before,r.kept_count,r.factory_count].every(n => Number.isSafeInteger(n) && n >= 0)
        || r.factory_count > 2 || !Number.isSafeInteger(r.last_external) || r.last_external > h.session_index) fail();
    const age = h.session_index-r.last_external;
    if (side==='bottom' && r.shadow_new && (!Number.isFinite(d.cnn_bottom_score)||!Number.isFinite(d.cnn_bottom_q90))) fail();
    const confirmed = side==='top' || d.cnn_bottom_score>=d.cnn_bottom_q90;
    if (r.factory_emitted !== (r.shadow_new && confirmed)) fail();
    if (r.active !== (age < 10) || r.hold !== (age >= 1 && age <= 10) || d.shadow_new !== r.shadow_new
        || r.h14_emitted !== (r.factory_emitted && !r.order_veto && r.pullback_pass)
        || (r.factory_emitted && !r.shadow_new) || (r.shadow_new && (r.source_gap || r.score === null || r.score < ref.q90))
        || r.emitted !== (r.h14_emitted && r.used_before === 0) || r.h25_veto !== (r.h14_emitted && !r.emitted)
        || r.kept_count !== r.used_before + Number(r.emitted) || (r.emitted && age !== 0)
        || r.event_id !== (r.emitted ? H25_MODEL+'/'+value.session+'/'+side : null)) fail();
  }
}

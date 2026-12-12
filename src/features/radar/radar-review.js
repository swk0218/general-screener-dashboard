import {decryptRadarEnvelope} from './radar-envelope.js';
import {readReview} from './review-reader.js';
import {authenticateQuantiles, authenticateReviewCuts, H25_REFERENCE} from './h25-primary.js';

const REF = H25_REFERENCE;
const sides = ['bottom', 'top'];
const valid = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
const half = n => Math.floor(n + 0.5 + 1e-12);
const clip = n => Math.max(0, Math.min(1, n));

/** Explicit private comparison. The ordinary dashboard route continues to load its original feed. */
export async function readRadarReview(betaBytes, passphrase, reviewBytes = null) {
  const {beta, review} = await readReview({betaBytes, passphrase, encryptedReview: reviewBytes, decryptBeta: decryptRadarEnvelope});
  if (review === null) return {beta, h25: null};
  const decision = review.decisions.at(-1);
  const fail = () => { throw Error('H25_REVIEW_DECISION_INVALID'); };
  if (beta.operating_status !== 'DAILY_MODEL_COMPUTED' || review.reference_sha256 !== REF || decision.model !== review.model || decision.reference_sha256 !== REF
      || decision.gauge?.presentation_version !== 'h25-original-signal-distance-v1'
      || decision.gauge.reference_version !== REF || typeof decision.eligible !== 'boolean') fail();
  const g = decision.gauge, norms = {}, issued = [];
  if (g.normalization !== undefined && (!g.normalization || typeof g.normalization !== 'object'
      || Array.isArray(g.normalization) || Object.keys(g.normalization).some(s => !sides.includes(s)))) fail();
  for (const side of sides) {
    const r = decision.rows?.[side], native = beta.scores[side];
    if (!r || typeof r.emitted !== 'boolean' || typeof r.active !== 'boolean' || !valid(r.threshold)) fail();
    if (r.emitted) {
      if (!decision.eligible || !r.active || !valid(r.score) || r.score < r.threshold
          || r.event_id !== review.model + '/' + decision.session + '/' + side) fail();
      issued.push(side);
    }
    const n = g.normalization?.[side];
    if (r.score === null || native === null) {
      if (native !== r.score || n !== undefined) fail();
      continue;
    }
    if (!valid(r.score) || !valid(native) || Math.abs(r.score - native) > 1e-12) fail();
    // No scalar does not exempt a supplied side from calibration or arithmetic checks.
    if (g.level === 'UNAVAILABLE' && n === undefined) continue;
    if (!n || !valid(n.q50) || n.q90 !== r.threshold || n.q50 >= n.q90 || n.q90 >= 1) fail();
    norms[side] = {p: clip((r.score-n.q50)/(n.q90-n.q50)), e: clip((r.score-n.q90)/(1-n.q90))};
    if (n.native_score !== r.score || !valid(n.proximity) || !valid(n.excess)
        || Math.abs(n.proximity-norms[side].p)>1e-12 || Math.abs(n.excess-norms[side].e)>1e-12) fail();
  }
  if (sides.some(s => decision.rows[s].score === null)) {
    if (g.level !== 'UNAVAILABLE' || g.score !== null) fail();
    await authenticateReviewCuts(decision.session, decision.rows, g.normalization);
  } else {
    await authenticateQuantiles(decision.session, g.normalization);
    if (!norms.top || !norms.bottom || typeof g.mixed !== 'boolean' || !valid(g.mixed_strength)) fail();
    const b = norms.bottom, t = norms.top;
    if (g.mixed !== (issued.length === 2 || b.p > 0 && t.p > 0) || Math.abs(g.mixed_strength-Math.min(b.p,t.p))>1e-12) fail();
    if (issued.length === 2) {
      if (g.level !== 'CONFLICT' || g.score !== null) fail();
    } else {
      const score = issued[0] === 'top' ? 80+half(20*t.e) : issued[0] === 'bottom' ? 19-half(19*b.e)
        : Math.max(20,Math.min(79,half(50+30*(t.p-b.p))));
      if (g.score !== score || g.level !== ['Extreme Low','Low','Neutral','High','Extreme High'][Math.min(4,Math.floor(score/20))]) fail();
    }
  }
  return {beta, h25: decision};
}

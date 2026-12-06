import {eventAssessment} from './event-assessment.js';
import {newsPresentation} from './news-presentation.js';
// Optional enrichment is isolated from the score/encryption contracts.
const text = value => typeof value === 'string' && value.trim() ? value.trim().slice(0,1200) : null;
const finite = value => typeof value === 'number' && Number.isFinite(value);
const timestamp = value => typeof value === 'string' && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));
export function safeSourceUrl(value) {
  if(typeof value !== 'string' || value.length > 2048 || /[\u0000-\u0020\u007f]/.test(value)) return null;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : null; } catch { return null; }
}
export const STATUS_COPY = Object.freeze({
  disabled:'AI 해설 꺼짐', ready:'검토 완료', evaluated:'검토 완료', cached:'저장된 검토 결과',
  fallback:'기존 점수 사용', unevaluated:'점수 반영 없음', unavailable:'AI 해설 없음', uncertain:'점수 반영 없음',
  stale:'이전 기록', invalid:'AI 해설 표시 불가',
});
const COLLECTION_SCOPE_COPY = Object.freeze({
  fmp_stock_news_first_page:'FMP 뉴스 첫 페이지에서 기준 시각에 맞는 소식을 살펴봤습니다.',
  unverified_candidate_set:'확인한 사업 소식의 범위에서 평가했습니다.',
});
const unavailable = () => ({status:'invalid',label:STATUS_COPY.invalid,
  reason:'AI가 검토한 내용을 표시할 수 없습니다.',events:[],scores:[]});
export function publicationDisplay(source, cutoff) {
  if(!source || !timestamp(cutoff))return null;
  const raw=source.published_at, meta=source.publication_time;
  if(meta == null)return timestamp(raw)&&Date.parse(raw)<=Date.parse(cutoff)?{publishedAt:raw}:null;
  if(typeof raw!=='string'||!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?$/.test(raw)
    ||meta.basis!=='fmp_publishedDate_timezone_unspecified'||meta.precision!=='local_datetime_timezone_unknown'
    ||meta.timezone!==null||meta.offset_enclosure_hours!==24
    ||!timestamp(meta.earliest_utc)||!timestamp(meta.latest_utc))return null;
  // UTC-shaped anchor is arithmetic only, never an inferred publication timezone.
  const normalized=raw.replace(' ','T'),anchor=Date.parse(normalized+'Z');
  if(!Number.isFinite(anchor)||new Date(anchor).toISOString().slice(0,19)!==normalized.slice(0,19)
    ||Date.parse(meta.earliest_utc)!==anchor-86400000||Date.parse(meta.latest_utc)!==anchor+86400000)return null;
  let upper=Date.parse(meta.latest_utc),observedAt=null;
  const observation=source.source_observation;
  if(observation!==undefined){
    if(!observation||observation.basis!=='successful_fmp_response'
      ||!timestamp(observation.observed_at)||!/^[a-f0-9]{64}$/.test(observation.payload_sha256)
      ||Date.parse(observation.observed_at)<Date.parse(meta.earliest_utc)
      ||Date.parse(observation.observed_at)>Date.parse(cutoff))return null;
    observedAt=observation.observed_at;
    upper=Math.min(upper,Date.parse(observedAt));
  }
  if(upper>Date.parse(cutoff))return null;
  return {publishedAt:raw,publicationTimeUnknown:true,...(observedAt?{observedAt}: {})};
}
function collectionCopy(summary) {
  if(!summary||!['raw_count','admitted_count','excluded_count'].every(k=>Number.isSafeInteger(summary[k])&&summary[k]>=0)
    ||summary.admitted_count+summary.excluded_count>summary.raw_count||typeof summary.pagination_may_continue!=='boolean')return null;
  const uncertain=summary.uncertain_time_count;
  if(uncertain!==undefined&&(!Number.isSafeInteger(uncertain)||uncertain<0||uncertain>summary.excluded_count))return null;
  const context=summary.boundary_context_count;
  if(context!==undefined&&(!Number.isSafeInteger(context)||context<0||context>summary.admitted_count))return null;
  return `수집 ${summary.raw_count}건 · ${context>0?'검토 후보':'검토한 소식'} ${summary.admitted_count}건${context>0?` · 90일 경계에 걸린 소식 ${context}건`:''} · 제외 ${summary.excluded_count}건${uncertain>0?` · 발행 시각 불확실 ${uncertain}건`:''}${summary.pagination_may_continue?' · 다음 페이지 후보가 더 있을 수 있음':''}`;
}
function stockEvent(event, cutoff, symbol, strategy) {
  const publication=publicationDisplay(event,cutoff),assessment=eventAssessment(event,strategy);
  if(!event || !assessment || !text(event.id) || event.symbol !== symbol || !publication || !safeSourceUrl(event.source_url)
    || !text(event.reason)) return null;
  return {id:event.id,summary:text(event.reason),assessment,...publication,sources:[{url:safeSourceUrl(event.source_url),label:'원문',quote:text(event.quote)}]};
}
const FAILURE_REASONS = Object.freeze({
  insufficient_evidence: '근거를 충분히 확인하지 못해 이번에는 기존 점수를 사용했습니다.',
  not_evaluated: '이 회차는 기존 점수로 선정했습니다.',
  assessment_persistence_failed: 'AI 검토 결과를 저장하지 못해 기존 점수를 사용했습니다.',
  incomplete_collection: '사업 소식을 충분히 모으지 못해 기존 점수를 사용했습니다.',
  configuration_missing: '이 회차는 기존 점수로 선정했습니다.',
  readiness_or_evidence_blocked: '이 회차는 기존 점수로 선정했습니다.',
  provider_or_contract_failure: 'AI가 검토한 결과를 받지 못했습니다.',
  provider_timeout: '시간 안에 AI 검토 결과를 받지 못해 기존 점수를 사용했습니다.',
  provider_http_error: 'AI 검토 결과를 받지 못해 기존 점수를 사용했습니다.',
  stale_event: '사업 소식의 시점을 확인하지 못해 기존 점수를 사용했습니다.',
  unbound_evidence: '사업 소식의 원문 근거를 확인하지 못해 기존 점수를 사용했습니다.',
  evaluation_unavailable: '이 회차에는 AI 검토 결과가 없습니다.',
  operating_window_closed: '정해진 시간 안에 AI 검토를 마치지 못했습니다.',
});

export function stockBriefing(recommendation) {
  const q = recommendation?.qualitative;
  if(q == null) return null;
  if(!q || typeof q !== 'object' || !Object.hasOwn(STATUS_COPY,q.status)) return unavailable();
  const failure=['fallback','unevaluated','unavailable','uncertain','stale','invalid'].includes(q.status);
  const reason=Object.hasOwn(FAILURE_REASONS,q.reason)?FAILURE_REASONS[q.reason]:failure?FAILURE_REASONS.evaluation_unavailable:text(q.reason);
  const base={status:q.status,label:STATUS_COPY[q.status],reason,events:[],scores:[],dataAsOf:timestamp(q.data_as_of)?q.data_as_of:null,analyzedAt:timestamp(q.analyzed_at)?q.analyzed_at:null};
  if(q.claim_evidence_complete===false)base.claimCopy='근거를 확인한 소식만 점수에 반영했습니다.';
  if(recommendation.strategy==='MLG'&&q.status==='unevaluated'
    &&finite(q.legacy_e)&&finite(q.retained_risk_e)&&q.retained_risk_e>=0
    &&q.retained_risk_e<=q.legacy_e&&q.legacy_e<=1){
    base.scores=[['이전 위험을 반영한 점수',q.retained_risk_e]];
  }
  if(q.legacy_risk_retained===true&&Number.isSafeInteger(q.legacy_observation_count)&&q.legacy_observation_count>0&&q.legacy_observation_count<=2000)base.legacyCopy=`이전에 기록한 위험 ${q.legacy_observation_count}건을 이번에도 반영했습니다.`;
  if(['evaluated','cached','unevaluated'].includes(q.status)&&Object.hasOwn(COLLECTION_SCOPE_COPY,q.collection_scope))base.scopeCopy=COLLECTION_SCOPE_COPY[q.collection_scope];
  if(['evaluated','cached','unevaluated'].includes(q.status)&&q.collection_scope==='fmp_stock_news_first_page')base.collectionCopy=collectionCopy(q.collection_summary);
  if(q.status==='unevaluated'&&recommendation.strategy==='TENX'&&finite(recommendation.quantitative_score)&&recommendation.ranking_basis==='quantitative_score'){
    base.scores=[['기존 점수',recommendation.quantitative_score],['사업 소식 보정','평가 없음'],['보정 후 점수','계산하지 않음']];
    base.rankingCopy='이번 선정 순위는 기존 점수로 정했습니다.';
  }
  if(['disabled','fallback','unevaluated','unavailable','uncertain','stale'].includes(q.status))return base;
  if(!base.dataAsOf || !base.analyzedAt || Date.parse(base.analyzedAt)<Date.parse(base.dataAsOf)) return unavailable();
  if(recommendation.strategy === 'TENX') {
    const s=recommendation.quantitative_score,t=recommendation.adjusted_score,adjustment=recommendation.qualitative_adjustment;
    if(!finite(s)||!Number.isInteger(adjustment)||Math.abs(adjustment)>3||q.q!==adjustment
      ||!finite(t)||Math.abs(t-Math.max(0,Math.min(100,s+adjustment)))>1e-8
      ||!['adjusted_score','quantitative_score'].includes(recommendation.ranking_basis))return unavailable();
    const event=q.event?stockEvent(q.event,base.dataAsOf,recommendation.symbol,'TENX'):null;
    if((q.event&&!event)||(adjustment!==0&&(!event||event.assessment.excluded))
      ||(q.event?.q!==undefined&&q.event.q!==adjustment))return unavailable();
    base.scores=[['기존 점수',s],['사업 소식 보정',adjustment],['보정 후 점수',t]];
    base.rankingCopy=recommendation.ranking_basis==='adjusted_score'?'이번 순위에는 보정한 점수를 사용했습니다.':'이번 순위는 기존 점수를 사용했고 보정값은 참고용입니다.';
    base.events=event?[event]:[];
    base.summary=event?.summary||base.reason||'확인한 뉴스에서 점수에 반영할 사업 소식이 없었습니다.';
    if(q.assessment_method==='verified_empty_candidate_set') {
      if(adjustment!==0||event||q.model!=='not_used'
        ||q.coverage?.scope!=='fmp_stock_news_first_page'
        ||q.coverage?.claim!=='retrieved_candidate_set_only')return unavailable();
      base.label='반영할 사업 소식 없음';
      base.summary='살펴본 FMP 뉴스에서 해당하는 소식을 찾지 못했습니다.';
      base.coverageCopy='FMP 뉴스 첫 페이지를 살펴봤습니다.';
      base.summary+=` · ${base.coverageCopy}`;
    }
  } else if(recommendation.strategy === 'MLG') {
    const validE=[0,.15,.35,.45,.55,.65,.8,.82,.9];
    if(![q.legacy_a,q.adopted_a].every(v=>[0,3].includes(v))||![q.legacy_e,q.adopted_e].every(v=>validE.includes(v))||!Array.isArray(q.events)||q.events.length>100)return unavailable();
    const events=q.events.map(e=>stockEvent(e,base.dataAsOf,recommendation.symbol,'MLG'));
    if(events.some(e=>!e)||new Set(events.map(e=>e.id)).size!==events.length)return unavailable();
    if(!finite(q.score_delta)||Math.abs(q.score_delta-(6*(q.adopted_e-q.legacy_e)+(q.adopted_a-q.legacy_a)))>1e-8)return unavailable();
    base.scores=[['AI 공급망 점수',`${q.legacy_a} → ${q.adopted_a}`],['사업 소식 점수',`${q.legacy_e} → ${q.adopted_e}`],['총점 변화',q.score_delta]];
    base.events=events;
    if(q.ai_evidence != null) {
      const evidence=q.ai_evidence;
      const publication=publicationDisplay(evidence,base.dataAsOf);
      const roles={semiconductor:'반도체 공급',compute_memory:'컴퓨팅·메모리 공급',connectivity:'연결 인프라 공급',datacenter_hardware:'데이터센터 장비 공급',model_cloud:'모델·클라우드 공급'};
      if(!['eligible','ineligible'].includes(q.ai_supply)||!evidence||evidence.symbol!==recommendation.symbol
        ||!safeSourceUrl(evidence.source_url)||!publication
        ||(q.ai_supply==='eligible'&&(!Object.hasOwn(roles,evidence.role)||q.adopted_a!==3))
        ||(q.ai_supply==='ineligible'&&q.adopted_a!==0))return unavailable();
      const summary=q.ai_supply==='eligible'?`AI 사업 판단 · ${roles[evidence.role]}`:'확인한 AI 공급 사업에는 가점을 반영하지 않았습니다.';
      base.aiEvidence={id:'ai-supply',summary,...publication,sources:[{url:safeSourceUrl(evidence.source_url),label:'사업 근거 원문'}]};
    }
    base.summary=events.find(e=>!e.assessment.excluded)?.summary||base.aiEvidence?.summary
      ||(events.length?'애널리스트 의견이나 기부는 사업 소식 점수에 반영하지 않았습니다.':base.reason||'이 회차에는 기존 평가 기준을 적용했습니다.');
  } else return unavailable();
  return base;
}
export const RADAR_SOURCE_VERIFICATION_COPY=Object.freeze({
  independent_original:'원문 확인',provider_citation:'검색 참조 · 원문 미확인',legacyunknown:'검증 범위 미기록',
});
export const RADAR_PUBLICATION_CONFIDENCE_COPY=Object.freeze({
  independently_verified:'발행 시각 확인',unverified:'보도 표기 · 원문 시각 미확인',unknown:'발행 시각 검증 여부 미기록',
});
const radarRecord=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const RADAR_INCOMPLETE_REASONS=new Set(['search_failed','insufficient_primary_sources',
  'publication_time_unverified','excerpt_unverified','scope_or_materiality_unverified',
  'conflicting_sources','tool_budget_exhausted']);

// Shape projection only: native source/receipt authentication belongs to the producer.
export function radarSourceEvidence(source,{dataAsOf,analyzedAt,receiptCutoff=dataAsOf}={}) {
  if(!radarRecord(source)||!timestamp(dataAsOf)||!timestamp(analyzedAt)||!timestamp(receiptCutoff))return null;
  const verification=source.source_verification===undefined?'legacyunknown':source.source_verification;
  const unverified=source.publication_time_unverified===undefined?null:source.publication_time_unverified;
  if(!Object.hasOwn(RADAR_SOURCE_VERIFICATION_COPY,verification)
    ||(source.publication_time_unverified!==undefined&&typeof unverified!=='boolean')
    ||(verification==='independent_original'&&unverified!==false)
    ||(verification==='provider_citation'&&unverified!==true))return null;
  const url=safeSourceUrl(source.url),published=source.published_at;
  if(!url||!timestamp(published)||Date.parse(published)>Date.parse(dataAsOf))return null;
  const supplied=[source.retrieved_at,source.received_at].filter(value=>value!=null);
  if(supplied.some(value=>!timestamp(value))
    ||(supplied.length===2&&Date.parse(supplied[0])!==Date.parse(supplied[1])))return null;
  const received=supplied[0]??null;
  if(received&&(Date.parse(received)<Date.parse(published)||Date.parse(received)>Date.parse(analyzedAt)))return null;
  const verified=verification==='independent_original'?true:unverified===true?false:null;
  return {url,label:text(source.publisher)||'원문',
    quote:verification==='provider_citation'?null:text(source.excerpt),
    publishedAt:published,sourcePublishedAt:published,sourceReceivedAt:received,
    receivedByDataCutoff:received===null?null:Date.parse(received)<=Date.parse(receiptCutoff),
    dataAsOf:receiptCutoff,sourceVerification:verification,publicationTimeUnverified:unverified,
    publicationTimeVerified:verified,
    publicationTimeConfidence:verified===true?'independently_verified':unverified===true?'unverified':'unknown',
    verificationScope:verification==='independent_original'?'received_excerpt_and_publication_clock':
      verification==='provider_citation'?'provider_consulted_url_only':null};
}

function radarCoverage(value) {
  const coverage=value.coverage;
  if(coverage!=null&&!radarRecord(coverage))return null;
  for(const key of ['search_complete','other_candidates_unverified','original_documents_not_all_verified'])
    if(coverage?.[key]!==undefined&&typeof coverage[key]!=='boolean')return null;
  const reason=coverage?.model_incomplete_reason??null;
  if(reason!==null&&!RADAR_INCOMPLETE_REASONS.has(reason))return null;
  const suppliedComplete=coverage?.search_complete;
  if(suppliedComplete===true&&reason!==null)return null;
  const complete=suppliedComplete===undefined&&reason!==null?false:suppliedComplete??null;
  const other=coverage?.other_candidates_unverified??null;
  const provider=value.events.some(event=>Array.isArray(event?.sources)&&event.sources.some(source=>source?.source_verification==='provider_citation'));
  const originals=provider?true:coverage?.original_documents_not_all_verified??null;
  if(['ready','cached'].includes(value.status)&&value.events.length===0
    &&(complete===false||other===true||originals===true))return null;
  return {searchComplete:complete,incompleteReason:reason,otherCandidatesUnverified:other,
    originalDocumentsNotAllVerified:originals};
}

export function radarBriefing(value, now=Date.now()) {
  if(value == null)return null;
  if(!radarRecord(value)||value.schema_version!=='radar_news_v1'||value.affects_beta!==false
    ||!['disabled','ready','cached','unavailable'].includes(value.status)
    ||!Array.isArray(value.events)||value.events.length>3)return unavailable();
  const coverage=radarCoverage(value);
  if(!coverage)return unavailable();
  const base={status:value.status,label:STATUS_COPY[value.status],events:[],scores:[],
    dataAsOf:timestamp(value.cutoff_at)?value.cutoff_at:null,
    analyzedAt:timestamp(value.analyzed_at)?value.analyzed_at:null,...coverage,
    emptyResultVerified:['ready','cached'].includes(value.status)&&value.events.length===0
      &&coverage.searchComplete===true&&!coverage.otherCandidatesUnverified};
  const notes=[],relabel=!['disabled','unavailable'].includes(value.status);
  if(base.searchComplete===false){
    if(relabel)base.label=value.status==='cached'?'저장된 일부 근거 · 검색 검토 미완료':'일부 근거 확인 · 검색 검토 미완료';
    notes.push('뉴스 검색을 마치지 못했습니다.');
  } else if(base.otherCandidatesUnverified){
    if(relabel)base.label=value.status==='cached'?'저장된 뉴스 · 일부 후보 미확인':'확인된 뉴스 · 일부 후보 미확인';
  } else if(base.originalDocumentsNotAllVerified&&relabel){
    base.label='검색 출처 확인 · 원문 별도 확인';
  } else if(base.searchComplete===null&&relabel){
    base.label='검색 완료 여부 미기록';
  }
  if(base.searchComplete===null&&relabel)notes.push('검색을 마쳤는지 확인할 기록이 없습니다.');
  if(base.otherCandidatesUnverified)notes.push('일부 뉴스 후보는 원문을 따로 확인하지 못했을 수 있습니다.');
  if(base.originalDocumentsNotAllVerified)
    notes.push('일부 링크는 검색 결과에서 확인했습니다.');
  if(notes.length)base.coverageCopy=notes.join(' ');
  if(['disabled','unavailable'].includes(value.status))return value.events.length?unavailable():base;
  if(!base.dataAsOf||!base.analyzedAt||Date.parse(base.analyzedAt)<Date.parse(base.dataAsOf)
    ||!text(value.run_id)||!text(value.policy_version)||!Number.isFinite(now)
    ||Date.parse(base.dataAsOf)>now+300000||Date.parse(base.analyzedAt)>now+300000)return unavailable();
  const sourceCutoff=value.status==='cached'?value.cached_cutoff_at:base.dataAsOf;
  if(value.status==='cached'&&(!timestamp(sourceCutoff)||Date.parse(sourceCutoff)>Date.parse(base.dataAsOf)))return unavailable();
  const seen=new Set();
  for(const event of value.events) {
    if(!radarRecord(event)||!text(event.event_id)||seen.has(event.event_id)||!text(event.headline)
      ||!text(event.summary)||!text(event.why_it_matters)||!timestamp(event.published_at)
      ||Date.parse(event.published_at)>Date.parse(base.dataAsOf)||!Array.isArray(event.sources)
      ||!event.sources.length||event.sources.length>10)return unavailable();
    seen.add(event.event_id);
    const sources=event.sources.map(source=>radarSourceEvidence(source,{
      dataAsOf:base.dataAsOf,analyzedAt:base.analyzedAt,receiptCutoff:sourceCutoff}));
    if(sources.some(source=>source===null))return unavailable();
    const presentation=newsPresentation(event);
    if(!presentation)return unavailable();
    const unverified=sources.some(source=>source.publicationTimeUnverified===true),
      verified=sources.every(source=>source.publicationTimeVerified===true);
    base.events.push({presentation,publicationTimeUnverified:unverified?true:verified?false:null,
      publicationTimeVerified:verified?true:unverified?false:null,
      publicationTimeConfidence:verified?'independently_verified':unverified?'unverified':'unknown',
      id:event.event_id,headline:text(event.headline),summary:text(event.summary),why:text(event.why_it_matters),
      publishedAt:event.published_at,sources});
  }
  if(base.events.some(event=>event.sources.some(source=>source.sourceVerification==='legacyunknown')))
    base.coverageCopy=[base.coverageCopy,'일부 출처는 원문과 발행 시각을 확인한 기록이 없습니다.'].filter(Boolean).join(' ');
  if(now-Date.parse(sourceCutoff)>24*60*60*1000){base.status='stale';base.label=STATUS_COPY.stale;base.emptyResultVerified=false;}
  if(value.status==='cached'){
    if(!timestamp(value.cached_analyzed_at)||Date.parse(value.cached_analyzed_at)<Date.parse(sourceCutoff)
      ||Date.parse(value.cached_analyzed_at)>Date.parse(base.analyzedAt))return unavailable();
    base.cacheDataAsOf=sourceCutoff;
    base.analyzedAt=value.cached_analyzed_at;
  }
  return base;
}

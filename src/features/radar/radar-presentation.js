import {isH25} from './h25-primary.js';
import { validateRadarDelivery } from './radar-contract.js';
import { observationState, validateObservationStatus } from './observation-status.js';

const LEVEL_COPY = {
  'Extreme Low':'저점 경보 발생', Low:'냉각 구간', Neutral:'중립 구간',
  High:'과열 구간', 'Extreme High':'고점 경보 발생',
};

// Both entry points consume the same validated packet, including stale/conflict states.
export function radarPresentation(delivery,status=undefined,now=Date.now()) {
  let data=null;
  try { if(delivery)data=validateRadarDelivery(delivery); } catch { /* Optional data fails closed. */ }
  const unavailable=!data||data.gauge.level==='UNAVAILABLE';
  const observation=data?.operating_status==='OBSERVATION_COMPUTED';
  const conflict=Boolean(data?.events.bottom&&data?.events.top);
  let currentStatus=null;
  try { if(status)currentStatus=validateObservationStatus(status); } catch { /* Retain dated data only. */ }
  const statusUnavailable=status!==undefined&&(!currentStatus
    ||observationState(currentStatus,now)==='UNAVAILABLE'
    ||currentStatus.source_session!==data?.session);
  const failed=data?.observation?.collection_status==='FAILED_RETAINED_DATED'||currentStatus?.status==='FAILED';
  const stale=Boolean(data)&&(['DATED_STALE_OBSERVATION','CACHED_STALE'].includes(data.gauge.data_status)
    ||failed||statusUnavailable||Boolean(currentStatus&&observationState(currentStatus,now)==='STALE'));
  const level=data?.gauge.level;
  // Operational failure does not invalidate the authenticated, dated model result.
  const retainedFailure=currentStatus?.status==='FAILED'&&currentStatus.failure_code!==null
    &&data?.operating_status==='DAILY_MODEL_COMPUTED'
    &&(data.observation?.collection_status==='FAILED_RETAINED_DATED'
      ||data.gauge.data_status==='DATED_OBSERVATION'&&data.observation?.expected_session===data.session);
  const awaitingNewInputs=currentStatus?.status==='STALE'&&currentStatus.failure_code===null
    &&currentStatus.expected_session>data?.session&&!failed
    &&data?.operating_status==='DAILY_MODEL_COMPUTED'&&data.gauge.data_status==='DATED_OBSERVATION'
    &&data.observation?.expected_session===data.session;
  const partialEvent=isH25(data)&&unavailable&&(data.events.bottom||data.events.top);
  const retainedResult=Boolean(data)&&(!unavailable||partialEvent)&&!statusUnavailable
    &&(retainedFailure||awaitingNewInputs)
    &&Date.parse(currentStatus.model_computed_at_utc)<=now+5*60000
    &&Date.parse(currentStatus.input_admitted_at_utc)<=now+5*60000;
  const displayUnavailable=(unavailable&&!partialEvent)||stale&&!retainedResult;
  const displayScore=displayUnavailable?null:data?.gauge.score??null;
  const headline=displayUnavailable?'시장 지수를 표시할 수 없습니다'
    :observation?'관측 점수만 표시':conflict?'저점·고점 경보 동시 발생':partialEvent?(data.events.bottom?'저점 경보 발생':'고점 경보 발생'):LEVEL_COPY[level];
  const eventKind=displayUnavailable||observation?'unavailable':conflict?'both':data.events.bottom?'bottom':data.events.top?'top':'none';
  const eventLabel={unavailable:'—',both:'저점·고점 동시 발생',bottom:'저점 경보',top:'고점 경보',none:'경보 없음'}[eventKind];
  // Product surfaces show the dated result, not the latest operational attempt.
  const notice=null;
  // Publish clocks only when their validated status belongs to this retained session.
  const provenanceStatus=currentStatus?.source_session===data?.session?currentStatus:null;
  const clocks={
    admitted:data?.observation?.first_seen_at_utc||provenanceStatus?.input_admitted_at_utc||provenanceStatus?.first_seen_at_utc||null,
    computed:data?.observation?.computed_at_utc||provenanceStatus?.model_computed_at_utc||provenanceStatus?.computed_at_utc||null,
    built:provenanceStatus?.built_at_utc||null,
    published:provenanceStatus?.published_at_utc||null,
  };
  // A completed, verified refresh is distinct from source/model/build/publication clocks.
  const refresh=currentStatus?.last_successful_refresh;
  // Legacy packets retain their verified first-publication evidence until a refresh receipt exists.
  const legacyPublished=!refresh&&!stale&&currentStatus?.status==='DATED'&&currentStatus?.publication_receipt_result_id===currentStatus?.engine_result_id
    &&Number.isSafeInteger(currentStatus?.publication_deployment_id)&&currentStatus.publication_deployment_id>0
    ?clocks.published:null;
  const refreshedAt=refresh?.completed_at_utc||legacyPublished;
  const completed=currentStatus?.schema_version==='radar_engine_status_v1'
    &&(currentStatus.status==='DATED'&&!stale||retainedResult&&Boolean(refresh))
    &&!unavailable&&refreshedAt
    &&Date.parse(refreshedAt)>=Date.parse(currentStatus.model_computed_at_utc)
    &&Date.parse(refreshedAt)<=now+5*60000?refreshedAt:null;
  const updateDate=completed?new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(completed)):null;
  // A missed expected check is not proof of scheduler failure or invalid math.
  const freshnessNote=provenanceStatus&&!statusUnavailable&&(!unavailable||partialEvent)
    ?['FAILED','STALE'].includes(provenanceStatus.status)?'이전 자료 유지'
      :Date.parse(provenanceStatus.next_scheduled_at_utc)<now
        &&(!completed||Date.parse(completed)<Date.parse(provenanceStatus.next_scheduled_at_utc))?'갱신 확인 대기':null
    :null;
  return {data,unavailable,observation,conflict,stale,failed,level,headline,eventKind,displayScore,clocks,updateDate,
    eventLabel,notice,retainedScore:retainedResult&&!unavailable,displayUnavailable,freshnessNote,basisDate:data?.session||null,
    sourceDate:retainedResult&&!updateDate?data.session:null};
}

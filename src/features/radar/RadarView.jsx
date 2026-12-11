import { RadarNews } from "../qualitative/Briefing.jsx";
import { TriangleAlert, BellOff } from 'lucide-react';
import {modelLabel,isH25} from './h25-primary.js';
import { SectionDisclosure } from '../../components/SectionElements.jsx';
import { useRadarPresentation } from './use-radar-presentation.js';
import { inputGaugeCards, thresholdPosition } from './gauge-model.js';
import { GaugeCard, InputProvenance, formatRadarNumber as number } from './GaugeCard.jsx';
import { RadarUpdate, RadarHeadline, RadarEventLabel } from './RadarSummary.jsx';
import { MarketGauge } from './MarketGauge.jsx';
import { SeasonalityCard } from './SeasonalityCard.jsx';
import { kstTime } from './observation-status.js';
import './radar.css';

const BANDS = [['저점 경보','0–19'],['냉각 구간','20–39'],['중립','40–59'],['과열 구간','60–79'],['고점 경보','80–100']];
function Disclosure({title,children}) {
  return <SectionDisclosure className="radar-explanation" title={title}>
    <div className="radar-detail-content">{children}</div>
  </SectionDisclosure>;
}

function DirectionSignal({side,data,unavailable:displayUnavailable,retained}) {
  const title=side==='bottom'?'저점':'고점',detail=data?.native_details?.[side];
  const unavailable=!data||displayUnavailable||(isH25(data)?data.scores[side]===null:data.gauge.level==='UNAVAILABLE');
  const position=unavailable?null:thresholdPosition(data?.scores?.[side],detail?.threshold);
  const calculated=!unavailable&&data?.operating_status==='DAILY_MODEL_COMPUTED'&&data.controller_evaluated===true&&Boolean(detail);
  const event=!unavailable&&data?.events?.[side]===true;
  const cnnKnown=Number.isFinite(detail?.cnn_bottom_score)&&Number.isFinite(detail?.cnn_bottom_q90);
  const checks=[['모델 기준',!position?'—':position.above?'충족':'미달']];
  if(side==='bottom')checks.push(['공포 지표',!calculated||!cnnKnown?'—':detail.cnn_bottom_score>=detail.cnn_bottom_q90?'충족':'미달']);
  const liveAlert=event&&!retained;
  return <section className={`radar-direction-card${event?' is-issued':''}`} aria-label={`${title} 경보 조건`}>
    <header className="radar-direction-heading"><h3>{title} 경보</h3></header>
    <div className={`radar-alert-outcome${event?' is-issued':''}`} role={liveAlert?'alert':undefined}>
      {event?<TriangleAlert size={22} aria-hidden="true"/>:calculated?<BellOff size={20} aria-hidden="true"/>:null}
      <strong>{unavailable||!calculated?'—':event?'경보 발생':'경보 없음'}</strong>
    </div>
    {position&&<figure className="radar-threshold-chart">
      <figcaption><span>원점수 <b>{number(data.scores[side],3)}</b></span><span>경보 기준 <b>{number(detail.threshold,3)}</b></span></figcaption>
      <div className="radar-threshold-track" role="meter" aria-label={`${title} 원점수와 경보 기준`} aria-valuemin={0} aria-valuemax={1} aria-valuenow={data.scores[side]} aria-valuetext={`원점수 ${number(data.scores[side],6)}, 경보 기준 ${number(detail.threshold,6)}, ${position.above?'기준 충족':'기준 미달'}`}>
        <span className="radar-threshold-fill" style={{width:`${position.score}%`}}/>
        <span className="radar-threshold-marker" style={{left:`${position.threshold}%`}}/>
      </div>
      <div className="radar-threshold-scale" aria-hidden="true"><span>0</span><span>1</span></div>
    </figure>}
    <dl className="radar-checks">{checks.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </section>;
}

export function RadarView({radarNews=null,delivery=null,seasonality=null,status=undefined}) {
  const {data,observation,conflict,stale,level,headline,eventLabel,eventKind,displayScore,clocks,updateDate,sourceDate,displayUnavailable,basisDate,freshnessNote}=useRadarPresentation(delivery,status);
  const cards=inputGaugeCards(displayUnavailable?null:data),retainedCards=inputGaugeCards(data),daily=data?.operating_status==='DAILY_MODEL_COMPUTED';
  return <section className="secondary-view radar-view">
    <h1 className="sr-only">시장 신호 ({modelLabel(data)})</h1>
    <RadarNews value={radarNews} />
    <section className="radar-gauge dashboard-panel" aria-labelledby="radar-composite-title">
      <header className="radar-score-meta"><h2 id="radar-composite-title">시장 전환 지수 ({modelLabel(data)})</h2><RadarUpdate date={updateDate} sourceDate={sourceDate} basisDate={basisDate} note={freshnessNote}/></header>
      <div className="radar-hero-content"><MarketGauge score={displayScore} level={displayUnavailable||level==='UNAVAILABLE'?'표시할 점수 없음':conflict?'두 경보가 함께 나와 단일 점수가 없습니다.':level}/>
        <div className="radar-reading"><h3 className="market-insight"><RadarHeadline headline={headline} alert={!displayUnavailable&&Boolean(data?.events.bottom||data?.events.top)}/></h3>
          <dl className="radar-event-summary"><dd><RadarEventLabel label={eventLabel} kind={eventKind}/></dd></dl>
        </div>
      </div>
      <div className="radar-band-legend" aria-label="점수 구간">{BANDS.map(([label,range],index)=><span key={label} className={Number.isInteger(displayScore)&&Math.min(4,Math.floor(displayScore/20))===index?'is-current':''}><b>{label}</b><small>{range}</small></span>)}</div>
      {!displayUnavailable&&data?.gauge.mixed_strength===1&&!conflict&&<p className="radar-mixed">저점·고점 지표가 모두 강합니다.</p>}
    </section>

    <section className="radar-section dashboard-panel" aria-labelledby="radar-conditions-title">
      <header className="radar-section-heading"><h2 id="radar-conditions-title">저점·고점 경보</h2></header>
      <div className="radar-directions">{['bottom','top'].map(side=><DirectionSignal key={side} side={side} data={data} unavailable={displayUnavailable} retained={stale}/>)}</div>
      <Disclosure title={displayUnavailable?'거래일별 관측 기록':'경보 기준과 기록'}>
        {data&&<p>미국 거래일 {data.session} · {number(data.gauge.score,0)} /100{data.events.bottom||data.events.top?` · ${data.events.bottom?'저점':''}${data.events.bottom&&data.events.top?'·':''}${data.events.top?'고점':''} 경보`:observation?' · 관측 점수만 표시':''}</p>}
        {displayUnavailable&&data?.gauge.mixed_strength===1&&!conflict&&<p>이 거래일에는 저점·고점 지표가 모두 강했습니다.</p>}
        <dl className="radar-provenance-list">{['bottom','top'].map(side=><div key={side}><dt>{side==='bottom'?'저점':'고점'} 점수 / 경보 기준 점수(q90)</dt><dd>{number(data?.scores?.[side],9)} / {number(data?.native_details?.[side]?.threshold,9)}<span>경보 유지 상태 · {daily&&!displayUnavailable&&typeof data?.active?.[side]==='boolean'?(data.active[side]?'유지 중':'유지되는 경보 없음'):'기록 없음'}</span></dd></div>)}</dl>
        <p>저점 공포 지표: {number(data?.native_details?.bottom?.cnn_bottom_score,9)} / 기준 {number(data?.native_details?.bottom?.cnn_bottom_q90,9)}</p>
        {daily&&data.gauge.normalization?.bottom&&data.gauge.normalization?.top&&<p>방향별 점수: 저점 {data.gauge.normalization.bottom.conditional_score} · 고점 {data.gauge.normalization.top.conditional_score} /100</p>}
        <p>경보는 발생 후 10거래일 동안 유지됩니다. 위 상태는 표시된 거래일의 기록입니다.</p>
      </Disclosure>
    </section>

    <section className="radar-section dashboard-panel" aria-labelledby="radar-model-title">
      <header className="radar-section-heading"><h2 id="radar-model-title">구성 지표</h2></header>
      <div className="radar-input-list">{cards.model.map(card=><GaugeCard key={card.key} card={card} model/>)}</div>
      <Disclosure title="지표 수치와 출처">
        <InputProvenance cards={[...retainedCards.reference,...retainedCards.model]}/>
        <dl className="radar-provenance-list radar-result-clocks">{[['자료를 받은 시각',clocks.admitted],['지수를 계산한 시각',clocks.computed],['처음 게시한 시각',clocks.published]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value?<time dateTime={value} title={value}>{kstTime(value)}</time>:'기록 없음'}</dd></div>)}</dl>
        <p>시장 구간을 보여 주는 100점 지표입니다. RSI와 VIX 수치는 참고용입니다.</p>
      </Disclosure>
    </section>
    <section className="radar-section dashboard-panel" aria-labelledby="radar-inputs-title">
      <header className="radar-section-heading"><h2 id="radar-inputs-title">보조 지표</h2></header>
      <div className="radar-reference-grid">{cards.reference.map(card=><GaugeCard key={card.key} card={card}/>)}</div>
      <SeasonalityCard data={seasonality}/>
    </section>
  </section>;
}


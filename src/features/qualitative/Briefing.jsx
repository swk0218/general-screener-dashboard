import { useEffect, useState } from 'react';
import { kstDateKey, SectionDisclosure, SectionFooter, UpdateBadge } from '../../components/SectionElements.jsx';
import { stockBriefing, radarBriefing } from './briefing-model.js';
import { screenerDisplayCopy } from '../../data/strategy-presentation.js';
import { AIBadge } from './AIBadge.jsx';
import {NewsImpactBadge} from './NewsImpact.jsx';
import {NewsCoverage,NewsEvidenceSummary,NewsSourceEvidence,newsEmptyCopy} from './NewsEvidence.jsx';
import './briefing.css';
const time = value => value ? new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})+' KST' : '기록 없음';
const number = value => typeof value==='number'?value.toLocaleString('ko-KR',{maximumFractionDigits:2}):value;
function Clock({label,value}) { return <span>{label} <time dateTime={value||undefined}>{time(value)}</time></span>; }
function Evidence({item, children}) {
  return <SectionDisclosure className="briefing-evidence" title="출처와 시각">{children}
    <div className="briefing-clocks">
      {item.publicationTimeUnverified?<span>보도에 적힌 시각 {item.publishedAt}</span>
        :item.publicationTimeUnknown?<span>발표 시각 {item.publishedAt} · 시간대 기록 없음</span>
        :<Clock label="발표 시각" value={item.publishedAt}/>}
      {item.observedAt?<Clock label="자료를 받은 시각" value={item.observedAt}/>:null}
    </div>
    <ul>{item.sources.map((source,index)=><li key={`${source.url}-${index}`}><a href={source.url} target="_blank" rel="noopener noreferrer">{source.label}</a>{Object.hasOwn(source,'sourceVerification')&&<NewsSourceEvidence source={source}/>} {source.quote?<p>{source.quote}</p>:null}</li>)}</ul></SectionDisclosure>;
}
function StockEvent({item}) {
  return <article className="briefing-stock-event"><div className="briefing-event-heading"><span className={'event-badge is-'+item.assessment.tone}>{item.assessment.label}</span>{item.assessment.note&&<small>{item.assessment.note}</small>}</div><p>{screenerDisplayCopy(item.summary)}</p><Evidence item={item}/></article>;
}
const sentences = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ko', { granularity: 'sentence' }) : null;

function lead(text) {
  if (!text || !sentences) return text;
  return Array.from(sentences.segment(text), part => part.segment).slice(0, 2).join('').trim();
}

function StockEvidence({ value, summary, noCandidates }) {
  const eligible = value.events.filter(event => !event.assessment.excluded);
  const excluded = value.events.filter(event => event.assessment.excluded);
  const notes = [...new Set([
    !value.events.length && value.summary, noCandidates && value.label, value.reason,
    value.scopeCopy, value.collectionCopy, value.coverageCopy, value.claimCopy, value.legacyCopy,
  ])].filter(copy => copy && copy !== summary);
  return <SectionDisclosure className="briefing-evidence" title="점수와 출처">
    {notes.map(copy => <p className="briefing-note" key={copy}>{screenerDisplayCopy(copy)}</p>)}
    {value.scores.length > 0 && <dl className="briefing-scores">
      {value.scores.map(([label, score]) => <div key={label}><dt>{label}</dt><dd>{number(score)}</dd></div>)}
    </dl>}
    {value.rankingCopy && <p className="briefing-note">{screenerDisplayCopy(value.rankingCopy)}</p>}
    {(value.dataAsOf || value.analyzedAt) && <div className="briefing-clocks">
      {value.dataAsOf && <Clock label="자료 기준" value={value.dataAsOf} />}
      {value.analyzedAt && <Clock label="분석" value={value.analyzedAt} />}
    </div>}
    {eligible.slice(0, 3).map(item => <StockEvent key={item.id} item={item} />)}
    {eligible.length > 3 && <SectionDisclosure className="briefing-evidence" title={`다른 사업 소식 ${eligible.length - 3}건`}>
      {eligible.slice(3).map(item => <StockEvent key={item.id} item={item} />)}
    </SectionDisclosure>}
    {excluded.length > 0 && <SectionDisclosure className="briefing-evidence briefing-excluded" title={`점수에 반영하지 않은 소식 ${excluded.length}건`}>
      {excluded.map(item => <StockEvent key={item.id} item={item} />)}
    </SectionDisclosure>}
    {value.aiEvidence && <div><p>{screenerDisplayCopy(value.aiEvidence.summary)}</p><Evidence item={value.aiEvidence} /></div>}
  </SectionDisclosure>;
}

export function StockBriefing({ recommendation, value = stockBriefing(recommendation) }) {
  if (!value) return null;
  const noModel = recommendation.qualitative.model === 'not_used';
  const noCandidates = value.status === 'evaluated' && noModel;
  const aiAvailable = ['ready', 'evaluated', 'cached'].includes(value.status) && !noModel;
  const status = value.claimCopy ? '확인한 근거만 반영' : value.status === 'evaluated' ? null : value.label;
  const summary = noCandidates ? '확인한 뉴스에서 점수에 반영할 사업 소식이 없었습니다.'
    : aiAvailable ? lead(value.summary) : value.reason || '이 회차에는 AI가 검토한 사업 소식이 없습니다.';
  const hasDetails = Boolean(value.summary || value.reason || value.scores.length || value.legacyCopy);
  return <section className="qualitative-briefing stock-briefing" data-status={value.status} aria-label={`${recommendation.symbol} 사업 소식과 점수 반영`}>
    <header>
      <div className="ai-section-heading"><h3>사업 소식과 점수 반영</h3>{aiAvailable && <AIBadge available title="AI가 사업 소식을 검토했습니다" />}</div>
      {status && <small>{screenerDisplayCopy(status)}</small>}
    </header>
    <p className="analysis-lead">{screenerDisplayCopy(summary)}</p>
    {hasDetails && <StockEvidence value={value} summary={summary} noCandidates={noCandidates} />}
  </section>;
}

function NewsTiming({ news }) {
  return <>
    <NewsCoverage news={news} />
    <div className="briefing-clocks">
      {news.dataAsOf && <Clock label="뉴스 기준 시각" value={news.cacheDataAsOf || news.dataAsOf} />}
      {news.analyzedAt && <Clock label="뉴스 해설 작성 시각" value={news.analyzedAt} />}
    </div>
  </>;
}

const POLITE_ENDS = {
  있: '있습니다', 없: '없습니다', 않: '않습니다', 같: '같습니다', 높: '높습니다', 낮: '낮습니다',
  크: '큽니다', 작: '작습니다', 좋: '좋습니다', 한: '합니다', 된: '됩니다', 이: '입니다',
  난: '납니다', 든: '듭니다', 온: '옵니다', 본: '봅니다', 준: '줍니다', 받: '받습니다',
  하: '합니다', 인: '입니다', 아니: '아닙니다', 다르: '다릅니다',
};

function politeNewsCopy(value) {
  if (!value) return '';
  // Older published prose can need an ending adjusted. Source quotes remain verbatim.
  return value.split(/(“[^”]*”|「[^」]*」|‘[^’]*’|"[^"]*"|'[^']*')/u)
    .map((part, index) => index % 2 ? part : part.replace(/(다르|아니|[가-힣])다(?=[.!?](?:\s|$)|$)/g, (whole, last) => {
      const finalConsonant = (last.charCodeAt(0) - 0xac00) % 28;
      return Object.hasOwn(POLITE_ENDS, last) ? POLITE_ENDS[last] : finalConsonant === 20 ? last + '습니다' : whole;
    })).join('').replace(/(니다|세요)$/, '$1.');
}

function MarketNewsRow({ item, news }) {
  const { impact, watchPoint } = item.presentation;
  const title = <><span className="radar-news-title">{item.headline}</span><NewsImpactBadge impact={impact} compact /></>;
  const next = politeNewsCopy(watchPoint);
  const headline = item.headline.replace(/[.!]$/, '');
  const lines = [...new Set([item.summary, item.why].filter(text => text.replace(/[.!]$/, '') !== headline)
    .map(politeNewsCopy))].filter(Boolean);
  const condition = politeNewsCopy(impact.condition);
  const hasImpactDetails = ['unassessed', 'mixed', 'uncertain'].includes(impact.direction);
  return <article className="radar-news-row">
    <SectionDisclosure title={title}>
      <div className="radar-news-detail">
        {next && !lines.includes(next) && next.replace(/[.!]$/, '') !== headline && <p className="radar-news-next">{next}</p>}
        {lines.map(line => <p key={line}>{line}</p>)}
        <Evidence item={item}>
          {hasImpactDetails && <p className="briefing-note">{impact.label}</p>}
          {impact.scope && condition && condition !== next && !lines.includes(condition) && <p>{condition}</p>}
          <NewsEvidenceSummary item={item} />
          <NewsTiming news={news} />
        </Evidence>
      </div>
    </SectionDisclosure>
  </article>;
}

export function RadarNews({value}) {
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{const refresh=()=>setNow(Date.now());const timer=setInterval(refresh,60000);window.addEventListener('focus',refresh);return()=>{clearInterval(timer);window.removeEventListener('focus',refresh);};},[]);
  const report=radarBriefing(value,now);
  if(!report)return null;
  const events = report.events.filter(({headline, summary, why, presentation}) =>
    !/\p{Script=Han}/u.test([headline, summary, why, presentation.watchPoint,
      presentation.impact.scope, presentation.impact.condition].join(' ')));
  const news = report.events.length && !events.length ? {...report, status:'unavailable', events}
    : {...report, events};
  const hasNews = news.events.length > 0;
  const aiAvailable = hasNews && news.events.some(item => item.presentation.impact.direction !== 'unassessed');
  const updated = kstDateKey(news.analyzedAt);
  return <section className="qualitative-briefing radar-news dashboard-panel" data-status={news.status} aria-label="시장 주요 뉴스">
    <header className="radar-news-heading">
      <div className="ai-section-heading"><h2>시장 주요 뉴스</h2>{aiAvailable && <AIBadge available title="AI 뉴스 해설" />}</div>
      {updated && <div className="briefing-header-meta"><UpdateBadge date={updated} meaning="뉴스 해설 작성일" /></div>}
    </header>
    {hasNews ? news.events.map(item => <MarketNewsRow key={item.id} item={item} news={news} />)
      : <>
        <p role="status">{newsEmptyCopy(news)}</p>
        {(news.dataAsOf || news.analyzedAt || news.coverageCopy) &&
          <SectionDisclosure className="briefing-evidence" title="뉴스를 살펴본 범위"><NewsTiming news={news} /></SectionDisclosure>}
      </>}
  </section>;
}
export function OverviewBriefing({ runs, onOpenDetail }) {
  const entries = [];
  for (const { picks } of runs) {
    for (const pick of picks) {
      const briefing = stockBriefing(pick);
      const summary = briefing?.events.find(event => !event.assessment.excluded)?.summary
        || briefing?.aiEvidence?.summary;
      if (summary) {
        entries.push({ pick, summary });
        break;
      }
    }
  }
  if (!entries.length) return null;
  return <section className="overview-briefing dashboard-panel" aria-labelledby="overview-briefing-title">
    <header><div className="ai-section-heading"><h2 id="overview-briefing-title">종목별 사업 소식</h2><AIBadge available title="AI가 정리한 사업 소식" /></div></header>
    <div className="mini-strategy-grid">
      {entries.map(({ pick, summary }) => <article key={pick.strategy}>
        <h3>{pick.symbol}</h3>
        <p>{screenerDisplayCopy(lead(summary))}</p>
        <SectionFooter onClick={() => onOpenDetail(pick.strategy, pick.run_id, pick.symbol)}>
          {pick.symbol} 종목 보기
        </SectionFooter>
      </article>)}
    </div>
  </section>;
}


import { useEffect, useState } from 'react';
import { kstDateKey, SectionAction, SectionDisclosure, SectionFooter, UpdateBadge } from '../../components/SectionElements.jsx';
import { strategyDisplayName, screenerDisplayCopy } from '../../data/strategy-presentation.js';
import { AIBadge } from './AIBadge.jsx';
import './briefing.css';

const DAY = 86_400_000;
const NAMES = {
  MLG: 'APEX', TENX: 'TENX', RADAR: '시장 흐름', NEWS: '시장 뉴스',
  PUBLISHED: '과거 성과', SEASONALITY: 'SPY 계절성',
};
const SCREENER_SCOPE = /^(?:MLG\s*(?:와|·|및|\/)\s*TENX|TENX\s*(?:와|·|및|\/)\s*MLG)\s*(?:(?:후보|종목)(?:군|들)?\s*)?(?:중|가운데)(?:에서는|에서|서는)?\s+/u;
const clock = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function Clock({ value }) {
  return <time dateTime={value}>{clock.format(new Date(value))} KST</time>;
}

function escapedTicker(ticker) {
  return ticker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mentionsTicker(text, ticker) {
  return new RegExp(`(^|[^A-Za-z0-9])${escapedTicker(ticker)}($|[^A-Za-z0-9])`).test(text);
}

function stockConclusion(text, ticker) {
  const parts = text.match(/^(.+?[.!?])\s+(.+)$/u);
  if (!parts || !SCREENER_SCOPE.test(parts[1]) || !mentionsTicker(parts[1], ticker)) return text;
  const [, focus, reason] = parts;
  const subject = new RegExp(`^${escapedTicker(ticker)}(?:은|는|이|가)\\s+`, 'u');
  const detail = reason.replace(SCREENER_SCOPE, '');
  const concise = subject.test(detail) ? detail.replace(subject, '') : reason;
  const plain = concise.replace(/(낮은|높은)\s+선행\s+(?:이익\s*배수|PER)/gu,
    (_, level) => `예상 이익 대비 ${level} 주가`);
  return `${focus} ${plain}`;
}

function briefingParagraphs({ rationale, symbol }) {
  const paragraphs = rationale.split(/\n{2,}/).map(text => text.trim().replace(
    /^(?:오늘\s+)?(?:시장 단계|시장 상황|시장 데이터|시황)(?:는|가|이)?\s*(?:아직\s+)?확인되지\s+않[^,]*,\s*/u, '',
  )).filter(Boolean);
  if (!symbol || !paragraphs.length) return paragraphs;
  if (paragraphs.length > 1) {
    paragraphs[1] = stockConclusion(paragraphs[1], symbol);
    return paragraphs;
  }
  const sentences = paragraphs[0].split(/(?<=[.!?])\s+/u);
  const stockStart = sentences.findIndex(sentence => mentionsTicker(sentence, symbol));
  return stockStart > 0
    ? [sentences.slice(0, stockStart).join(' '), sentences.slice(stockStart).join(' ')]
    : paragraphs;
}

function BriefingCard({ headline, paragraphs = [], date, actions, children, recent = false, aiAvailable = false }) {
  const basis = kstDateKey(date);
  return <section className="daily-briefing dashboard-panel" aria-labelledby="daily-briefing-title">
    <header>
      <div className="ai-section-heading"><h2 id="daily-briefing-title">{recent ? '최근 브리핑' : '오늘의 브리핑'}</h2>{aiAvailable && <AIBadge available />}</div>
      {basis && <UpdateBadge date={basis} meaning="브리핑 작성일" />}
    </header>
    <div className="daily-briefing-body">
      <h3 className="daily-briefing-conclusion">{screenerDisplayCopy(headline.replace(/[.!]$/, ''))}</h3>
      {paragraphs.filter(text => text !== headline).map((text, index) =>
        <p className="daily-briefing-reason" key={index}>{screenerDisplayCopy(text)}</p>)}
    </div>
    {(actions || children) && <SectionFooter actions={
      <div className="daily-briefing-controls">
        {actions && <div className="daily-briefing-actions">{actions}</div>}
        {children && <SectionDisclosure title="브리핑 근거" className="daily-briefing-evidence">
          <div className="daily-briefing-evidence-body">{children}</div>
        </SectionDisclosure>}
      </div>
    } />}
  </section>;
}

function ReportEvidence({ report, cited }) {
  const { headline, rationale, watch_trigger: next, reversal_trigger: change } = report.action;
  return <>
    {change !== headline && change !== next && change !== rationale && <dl className="daily-briefing-conditions">
      <div><dt>판단이 달라지는 경우</dt><dd>{screenerDisplayCopy(change)}</dd></div>
    </dl>}
    <div className="daily-briefing-sources">
      {report.run_identities.map(source => {
        const facts = cited.filter(item => item.strategy === source.strategy);
        if (!facts.length) return null;
        return <section key={source.strategy} aria-label={NAMES[source.strategy] + ' 근거'}>
          <h4>{NAMES[source.strategy]}</h4>
          <ul>{facts.map(fact => <li key={fact.id}>{screenerDisplayCopy(fact.text)}
            {fact.url && <> · <a href={fact.url} target="_blank" rel="noopener noreferrer">원문 보기</a></>}
          </li>)}</ul>
          <p className="daily-briefing-meta">자료 기준 시각 <Clock value={source.as_of} />
            {source.strategy === 'RADAR' && <> · 미국 거래일 {source.trading_date}</>}
            {source.quality === 'limited' && ' · 일부 자료를 참고했습니다.'}</p>
        </section>;
      })}
    </div>
    <p className="daily-briefing-meta">분석 기준 시각 <Clock value={report.data_as_of} /> · 브리핑 작성 시각 <Clock value={report.generated_at} /></p>
  </>;
}

export function RunBriefing({ report, onOpenDetail, onRadar }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!report) return;
    const deadlines = [Date.parse(report.data_as_of) + DAY, Date.parse(report.generated_at),
      ...report.run_identities.map(source => Date.parse(source.valid_until))];
    let timer;
    function update() {
      const time = Date.now();
      setNow(time);
      clearTimeout(timer);
      const next = Math.min(...deadlines.filter(deadline => deadline > time));
      if (Number.isFinite(next)) timer = setTimeout(update, Math.min(next - time + 5, 2_147_483_647));
    }
    update();
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [report]);
  if (!report) return <BriefingCard headline="오늘의 브리핑이 아직 없습니다"
    actions={<SectionAction onClick={onRadar}>시장 흐름 보기</SectionAction>} />;
  const action = report.action;
  const cited = report.evidence.filter(fact => action.evidence_ids.includes(fact.id));
  const future = now < Date.parse(report.generated_at) - 5000;
  const recent = now >= Date.parse(report.data_as_of) + DAY
    || report.run_identities.some(source => Date.parse(source.valid_until) > Date.parse(report.data_as_of)
      && now >= Date.parse(source.valid_until) && cited.some(row => row.strategy === source.strategy));
  if (future || report.status === 'fallback') {
    return <BriefingCard
      headline={future || report.reason === 'insufficient_current_context'
        ? '오늘의 브리핑이 아직 없습니다' : '오늘의 브리핑을 만들지 못했습니다'}
      actions={<SectionAction onClick={onRadar}>시장 흐름 보기</SectionAction>}
    />;
  }
  const companies = action.symbol ? report.run_identities.filter(source => ['MLG', 'TENX'].includes(source.strategy)
    && cited.some(row => row.strategy === source.strategy && row.symbol === action.symbol)) : [];
  const marketSources = cited.some(fact => fact.strategy === 'NEWS' || fact.strategy === 'RADAR');
  const actions = companies.length
    ? companies.map(source => <SectionAction key={source.strategy}
      onClick={() => onOpenDetail(source.strategy, source.run_id, action.symbol)}>
      {companies.length > 1 ? strategyDisplayName(source.strategy) + ' ' : ''}{action.symbol} 종목 보기
    </SectionAction>)
    : marketSources && <SectionAction onClick={onRadar}>뉴스와 시장 흐름 보기</SectionAction>;
  return <BriefingCard headline={action.headline} paragraphs={briefingParagraphs(action)}
    date={report.generated_at} actions={actions} recent={recent} aiAvailable>
    <ReportEvidence report={report} cited={cited} />
  </BriefingCard>;
}

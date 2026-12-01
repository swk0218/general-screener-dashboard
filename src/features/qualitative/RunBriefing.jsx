import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { AIBadge } from './AIBadge.jsx';
import './briefing.css';

const DAY = 86_400_000;
const NAMES = {
  MLG: 'MLG', TENX: 'TENX', RADAR: '시장 흐름', NEWS: '시장 뉴스',
  PUBLISHED: '과거 성과', SEASONALITY: 'SPY 계절성',
};
const day = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'long', day: 'numeric',
});
const clock = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function Clock({ value }) {
  return <time dateTime={value}>{clock.format(new Date(value))} KST</time>;
}

export function BriefingCard({ headline, summary, date, actions, children, aiAvailable = false }) {
  return <section className="daily-briefing" aria-labelledby="daily-briefing-title">
    <header>
      <div className="ai-section-heading"><h2 id="daily-briefing-title">오늘의 브리핑</h2><AIBadge available={aiAvailable} /></div>
      {date && <time dateTime={date}>{day.format(new Date(date))}</time>}
    </header>
    <div className="daily-briefing-body">
      <h3>{headline}</h3>
      <p>{summary}</p>
    </div>
    {actions && <div className="daily-briefing-actions">{actions}</div>}
    {children && <details className="daily-briefing-evidence">
      <summary>판단 근거 <ChevronRight size={16} aria-hidden="true" /></summary>
      <div className="daily-briefing-evidence-body">{children}</div>
    </details>}
  </section>;
}

export function BriefingLink({ href, onClick, children }) {
  const label = <>{children}<ChevronRight size={16} aria-hidden="true" /></>;
  return href
    ? <a className="daily-briefing-link" href={href}>{label}</a>
    : <button className="daily-briefing-link" type="button" onClick={onClick}>{label}</button>;
}

function ReportEvidence({ report, cited }) {
  return <>
    <dl className="daily-briefing-conditions">
      <div><dt>다음에 볼 것</dt><dd>{report.action.watch_trigger}</dd></div>
      <div><dt>판단을 바꿀 때</dt><dd>{report.action.reversal_trigger}</dd></div>
    </dl>
    <div className="daily-briefing-sources">
      {report.run_identities.map(source => {
        const facts = cited.filter(item => item.strategy === source.strategy);
        if (!facts.length) return null;
        return <section key={source.strategy} aria-label={NAMES[source.strategy] + ' 근거'}>
          <h4>{NAMES[source.strategy]}</h4>
          <p className="daily-briefing-meta">자료 기준 <Clock value={source.as_of} />
            {source.strategy === 'RADAR' && <> · 미국 거래일 {source.trading_date}</>}
            {source.quality === 'limited' && ' · 확인 범위 제한'}</p>
          <ul>{facts.map(fact => <li key={fact.id}>{fact.text}
            {fact.url && <> · <a href={fact.url} target="_blank" rel="noopener noreferrer">원문 보기</a></>}
          </li>)}</ul>
        </section>;
      })}
    </div>
    <p className="daily-briefing-meta">자료를 본 시각 <Clock value={report.data_as_of} /> · AI 작성 <Clock value={report.generated_at} /></p>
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
  if (!report) return null;
  const action = report.action;
  const cited = report.evidence.filter(fact => action.evidence_ids.includes(fact.id));
  const expired = now < Date.parse(report.generated_at) - 5000
    || now >= Date.parse(report.data_as_of) + DAY
    || report.run_identities.some(source => Date.parse(source.valid_until) > Date.parse(report.data_as_of)
      && now >= Date.parse(source.valid_until) && cited.some(row => row.strategy === source.strategy));
  if (expired || report.status === 'fallback') {
    const waitingForMarket = !expired && report.reason === 'insufficient_current_context';
    return <BriefingCard
      date={expired ? null : report.data_as_of}
      headline={waitingForMarket ? '최신 시장 흐름을 기다리고 있습니다' : '오늘의 브리핑이 아직 없습니다'}
      summary={waitingForMarket
        ? '최근 미국장 자료를 확인한 뒤 오늘의 판단을 전합니다.'
        : '시장 흐름과 상위 종목은 계속 확인할 수 있습니다.'}
      actions={<BriefingLink onClick={onRadar}>시장 흐름 보기</BriefingLink>}
    />;
  }
  const companies = action.symbol ? report.run_identities.filter(source => ['MLG', 'TENX'].includes(source.strategy)
    && cited.some(row => row.strategy === source.strategy && row.symbol === action.symbol)) : [];
  const actions = companies.length > 0 && companies.map(source => <BriefingLink key={source.strategy}
    onClick={() => onOpenDetail(source.strategy, source.run_id, action.symbol)}>
    {companies.length > 1 ? source.strategy + ' ' : ''}{action.symbol} 종목 보기
  </BriefingLink>);
  return <BriefingCard headline={action.headline} summary={action.rationale} date={report.data_as_of} actions={actions} aiAvailable>
    <ReportEvidence report={report} cited={cited} />
  </BriefingCard>;
}

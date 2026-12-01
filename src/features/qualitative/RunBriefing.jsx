import {useEffect, useState} from 'react';
import {ChevronRight} from 'lucide-react';

const DAY = 86_400_000;
const NAMES = {MLG:'MLG', TENX:'TENX', RADAR:'시장 Radar', NEWS:'시장 뉴스',
  PUBLISHED:'검증된 성과', SEASONALITY:'SPY 계절성'};
const STANCES = {prioritize:'우선 검토', watch:'관찰', wait:'신규 행동 보류'};
const REASONS = {
  insufficient_current_context:'최신 시장 관측이나 종목 근거가 부족합니다.',
  policy_missing:'이번 발행에 승인된 작성 조건을 확인할 수 없습니다.',
  budget_blocked:'이번 발행의 예산 또는 작성 횟수 조건이 충족되지 않았습니다.',
  provider_timeout:'작성 시간이 초과됐습니다.',
  provider_error:'작성 서비스 응답을 확인할 수 없습니다.',
  invalid_response:'작성된 보고서의 근거를 확인할 수 없습니다.',
};
const kst = new Intl.DateTimeFormat('ko-KR', {timeZone:'Asia/Seoul', year:'numeric',
  month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'});

function Clock({value}) {
  return <time dateTime={value}>{kst.format(new Date(value))} KST</time>;
}

function Evidence({report}) {
  const citations = new Set(report.action.evidence_ids);
  return <details className="daily-briefing-evidence">
    <summary>판단 근거와 자료 시점</summary>
    {report.run_identities.map(source => {
      const facts = report.evidence.filter(item => item.strategy === source.strategy && citations.has(item.id));
      return <section key={source.strategy} aria-label={NAMES[source.strategy]+' 근거'}>
        <h4>{NAMES[source.strategy]} {source.quality === 'limited' && <small>확인 범위 제한</small>}</h4>
        <p className="daily-briefing-meta">자료 기준 <Clock value={source.as_of}/>
          {source.strategy === 'RADAR' && <> · 미국 거래일 {source.trading_date}</>}</p>
        {facts.length > 0 && <ul>{facts.map(fact => <li key={fact.id}>{fact.text}
          {fact.url && <> · <a href={fact.url} target="_blank" rel="noopener noreferrer">원문 보기</a></>}</li>)}</ul>}
      </section>;
    })}
  </details>;
}

export function RunBriefing({report, onOpenDetail}) {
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
  const ready = !expired && report.status !== 'fallback';
  const companies = ready && action.symbol ? report.run_identities.filter(source => ['MLG','TENX'].includes(source.strategy)
    && cited.some(row => row.strategy === source.strategy && row.symbol === action.symbol)) : [];
  return <section className="daily-briefing" aria-labelledby="daily-briefing-title">
    <header><h2 id="daily-briefing-title">오늘의 투자 브리핑</h2>
      {ready && <span className="daily-briefing-meta">{report.status === 'cached' ? '저장된 AI 보고서' : 'AI 작성'} · {report.model}</span>}
    </header>
    {ready ? <div className="daily-briefing-body">
      <p className="daily-briefing-stance">{STANCES[action.stance]}{action.symbol && ' · '+action.symbol}</p>
      <h3>{action.headline}</h3>
      <p>{action.rationale}</p>
      {companies.map(source => <button type="button" key={source.strategy} className="daily-briefing-detail"
        onClick={() => onOpenDetail(source.strategy, source.run_id, action.symbol)}>
        {source.strategy} · {action.symbol} 종목 상세 <ChevronRight size={14} aria-hidden="true"/>
      </button>)}
      <dl><div><dt>다음 확인 조건</dt><dd>{action.watch_trigger}</dd></div>
        <div><dt>판단을 바꿀 조건</dt><dd>{action.reversal_trigger}</dd></div></dl>
    </div> : <p className="daily-briefing-hold">{expired ? '보고서의 유효 시간이 지났습니다. 새 판단을 기다립니다.'
      : '새 투자 판단을 보류합니다. '+REASONS[report.reason]}</p>}
    <footer>
      <p className="daily-briefing-meta">자료 기준 <Clock value={report.data_as_of}/> · {report.status === 'fallback' ? '처리' : '작성'} <Clock value={report.generated_at}/></p>
      {report.run_identities.length > 0 && <Evidence report={report}/>}
    </footer>
  </section>;
}

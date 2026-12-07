import { kstTime } from './observation-status.js';

export const formatRadarNumber = (value, digits=3) => typeof value === 'number' && Number.isFinite(value)
  ? value.toLocaleString('ko-KR', {maximumFractionDigits:digits}) : '—';

const INPUT_TITLES = {
  cnn_score: 'Fear & Greed Index',
  vix: 'VIX Index',
  rsi14: 'RSI (14)',
  cnn_rank: 'Fear & Greed Index의 과거 순위',
  return20_risk: '최근 20거래일 수익률',
  trend200_risk: '200일 이동평균선과의 거리',
  RV20_rank: '최근 20거래일 변동성의 과거 순위',
  log_implied_realized: '예상 변동성(VIX)과 실제 변동성의 비율',
};

export function GaugeCard({card, model=false}) {
  const title=INPUT_TITLES[card.key]||card.title;
  const signed=['return20_risk','trend200_risk','log_implied_realized'].includes(card.key);
  const rankInput=['cnn_rank','RV20_rank'].includes(card.key);
  const value=<div className="radar-card-value"><strong>{formatRadarNumber(card.value,model?3:2)}</strong><span>{card.key==='log_implied_realized'?'로그 변환':signed?'변동성 반영':card.unit}</span></div>;
  return <article className={model?'radar-input-row':'radar-reference-item'} data-input={card.key}>
    <div className="radar-input-heading"><div className="radar-input-label"><h3>{title}</h3></div>{value}</div>
    {model&&rankInput&&card.position!==null&&<div className="radar-input-reading"><div className="radar-input-position">
      <span>직전 252거래일 비교</span>
      <div className="radar-mini-track" role="meter" aria-label={`${title} · 직전 252거래일 중 위치`}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={card.position??undefined}>
        {card.position!==null&&<i style={{left:`${card.position}%`}} />}
      </div>
      <div className="radar-input-scale" aria-hidden="true"><span>0</span><span>100</span></div>
    </div></div>}
  </article>;
}

export function InputProvenance({cards}) {
  return <dl className="radar-provenance-list">{cards.map(card=><div key={card.key}>
    <dt>{INPUT_TITLES[card.key]||card.title}</dt><dd><span>원래 수치 {card.value??'—'} {card.unit} · {card.basis}{card.position!==null&&` · 위치 ${formatRadarNumber(card.position,6)} /100`}</span>
      <span>{card.metadata.source} · 자료 기준일 {card.metadata.source_date||'—'} · 받은 시각 {card.metadata.received_at_utc?kstTime(card.metadata.received_at_utc):'—'}</span></dd>
  </div>)}</dl>;
}

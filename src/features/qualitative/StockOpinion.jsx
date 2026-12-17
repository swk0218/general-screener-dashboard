import { screenerDisplayCopy } from '../../data/strategy-presentation.js';
import { AIBadge } from './AIBadge.jsx';

export function StockOpinion({ symbol, opinion, compact = false }) {
  const Heading = compact ? 'h3' : 'h2';
  return <section className="stock-opinion" aria-label={`${symbol} 종목 해설`}>
    <header className="ai-section-heading">
      <Heading>종목 해설</Heading>
      {opinion && <AIBadge available title="AI가 선정 이유와 투자에 주는 의미를 해설했습니다" />}
    </header>
    {opinion ? <>
      <p><strong>{screenerDisplayCopy(opinion.lead)}</strong></p>
      {opinion.explanation !== opinion.lead && <p>{screenerDisplayCopy(opinion.explanation)}</p>}
    </> : <p>이 회차에는 종목 해설이 없습니다.</p>}
  </section>;
}

import { AIBadge } from './AIBadge.jsx';

export function StockOpinion({ symbol, opinion, compact = false }) {
  const Heading = compact ? 'h3' : 'h2';
  return <section className="stock-opinion" aria-label={`${symbol} 종목 의견`}>
    <header className="ai-section-heading">
      <Heading>종목 의견</Heading>
      {opinion.usesAiEvidence && <AIBadge label="AI 근거" available />}
    </header>
    <p><strong>{opinion.lead}</strong>{' '}{opinion.explanation}</p>
  </section>;
}

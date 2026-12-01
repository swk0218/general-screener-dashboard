import { AIBadge } from './AIBadge.jsx';

export function StockOpinion({ symbol, opinion, compact = false }) {
  const Heading = compact ? 'h3' : 'h2';
  return <section className="stock-opinion" aria-label={`${symbol} 종목 의견`}>
    <header className="ai-section-heading">
      <Heading>종목 의견</Heading>
      <AIBadge available={opinion.usesAiEvidence}
        title={opinion.usesAiEvidence ? '검증된 AI 근거를 반영한 의견' : '저장된 수치로 작성한 의견'} />
    </header>
    <p><strong>{opinion.lead}</strong>{' '}{opinion.explanation}</p>
  </section>;
}

import { AIBadge } from './AIBadge.jsx';

export function StockOpinion({ symbol, opinion, compact = false }) {
  const Heading = compact ? 'h3' : 'h2';
  return <section className="stock-opinion" aria-label={`${symbol} 종목 브리핑`}>
    <header className="ai-section-heading">
      <Heading>종목 브리핑</Heading>
      {opinion && <AIBadge available title="GPT가 선정 근거를 해설한 브리핑" />}
    </header>
    {opinion ? <>
      <p><strong>{opinion.lead}</strong></p>
      {opinion.explanation !== opinion.lead && <p>{opinion.explanation}</p>}
    </> : <p>이 선정 기록의 AI 브리핑은 아직 없습니다.</p>}
  </section>;
}

export function AIBadge({ available = false }) {
  return <span className="ai-badge" data-available={available}
    title={available ? 'AI 분석 결과' : 'AI 기능'}>AI</span>;
}

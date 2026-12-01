import { Badge } from '@astryxdesign/core/Badge';

export function AIBadge({ available = false }) {
  return <Badge label="AI" variant={available ? 'teal' : 'neutral'}
    className="ai-badge" data-available={available} title={available ? 'AI 분석 결과' : 'AI 기능'} />;
}

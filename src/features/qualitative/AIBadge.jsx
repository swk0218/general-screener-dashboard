import { Badge } from '@astryxdesign/core/Badge';

export function AIBadge({ available = false, label = 'AI' }) {
  return <Badge label={label} variant={available ? 'teal' : 'neutral'}
    className="ai-badge" data-available={available} title={available ? 'AI 분석 결과' : 'AI 기능'} />;
}

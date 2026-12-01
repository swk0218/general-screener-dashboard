import { Badge } from '@astryxdesign/core/Badge';

export function AIBadge({ available = false, label = 'AI', title = available ? 'AI 분석 결과' : 'AI 기능' }) {
  return <Badge label={label} variant={available ? 'teal' : 'neutral'}
    className="ai-badge" data-available={available} title={title} />;
}

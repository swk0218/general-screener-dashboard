const compactLabels = { positive: '긍정', negative: '부정', neutral: '중립' };

export function NewsImpactBadge({ impact, compact = false }) {
  const direction = compact && !Object.hasOwn(compactLabels, impact.direction) ? 'neutral' : impact.direction;
  const className = compact ? 'news-impact' : 'event-badge news-impact is-' + direction;
  return <span className={className} data-direction={direction}>
    {compact ? compactLabels[direction] : impact.label}
  </span>;
}

export function NewsImpact({presentation,reviewer=false}) {
  return <div className="news-interpretation">
    {reviewer&&<small className="briefing-note">추가 검토 해석 · 새 GPT 판단 아님</small>}
    <p className="news-watch-point"><strong>봐야 할 포인트</strong> {presentation.watchPoint}</p>
    <div className="news-impact-line"><NewsImpactBadge impact={presentation.impact} />{presentation.impact.scope&&<span className="news-impact-scope">{presentation.impact.scope}</span>}</div>
    {presentation.impact.condition&&<p className="news-impact-condition">{presentation.impact.condition}</p>}
  </div>;
}

const compactLabels = { positive: '긍정', negative: '부정', neutral: '중립' };

export function NewsImpactBadge({ impact, compact = false }) {
  const { direction } = impact;
  if (compact && !Object.hasOwn(compactLabels, direction)) return null;
  const className = compact ? 'news-impact' : 'event-badge news-impact is-' + direction;
  return <span className={className} data-direction={direction}>
    {compact ? compactLabels[direction] : impact.label}
  </span>;
}

export function NewsImpact({presentation,reviewer=false}) {
  return <div className="news-interpretation">
    {reviewer&&<small className="briefing-note">검수용 해석</small>}
    <p className="news-watch-point">{presentation.watchPoint}</p>
    <div className="news-impact-line"><NewsImpactBadge impact={presentation.impact} />{presentation.impact.scope&&<span className="news-impact-scope">{presentation.impact.scope}</span>}</div>
    {presentation.impact.condition&&<p className="news-impact-condition">{presentation.impact.condition}</p>}
  </div>;
}

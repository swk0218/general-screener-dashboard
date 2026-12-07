const incompleteReasons = {
  search_failed: '뉴스 검색을 마치지 못했습니다.',
  insufficient_primary_sources: '직접 확인한 출처가 충분하지 않았습니다.',
  publication_time_unverified: '발행 시각을 확인하지 못했습니다.',
  excerpt_unverified: '원문 내용을 확인하지 못했습니다.',
  scope_or_materiality_unverified: '뉴스가 시장에 미치는 범위를 확인하지 못했습니다.',
  conflicting_sources: '출처마다 내용이 달랐습니다.',
  tool_budget_exhausted: '정해진 검색 범위 안에서 확인을 마치지 못했습니다.',
};
const displayTime = value => {
  if (!value) return '기록 없음';
  if (!Number.isFinite(Date.parse(value))) return value;
  return new Date(value).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }) + ' KST';
};
function Clock({value}) {
  return <time dateTime={value || undefined} title={value || undefined}>{displayTime(value)}</time>;
}

export function NewsCoverage({news}) {
  if (!news) return null;
  const reason = Object.hasOwn(incompleteReasons, news.incompleteReason) ? incompleteReasons[news.incompleteReason] : null;
  const copy = reason || news.coverageCopy;
  return copy ? <p className="briefing-note">{copy}</p> : null;
}

export function newsEmptyCopy(news) {
  if (news?.status === 'disabled') return '시장 뉴스 해설을 제공하지 않습니다.';
  if (news?.status === 'stale') return '이 날짜에 표시할 주요 뉴스가 없습니다.';
  if (news?.emptyResultVerified === true) return '확인한 범위에서 주요 뉴스를 찾지 못했습니다.';
  if (news?.status === 'unavailable') return '주요 뉴스를 불러오지 못했습니다.';
  return '주요 뉴스를 아직 표시할 수 없습니다.';
}

export function NewsEvidenceSummary({item}) {
  const sources = item.sources || [];
  // Each source already labels its own verification and publication clock.
  const verificationKinds = new Set(sources.map(source => source.sourceVerification));
  return verificationKinds.size > 1
    ? <p className="briefing-note">출처마다 확인한 범위가 다릅니다.</p> : null;
}

export function NewsSourceEvidence({source}) {
  const verified = source.sourceVerification === 'independent_original';
  const cited = source.sourceVerification === 'provider_citation';
  const publishedAt = source.sourcePublishedAt || source.publishedAt;
  return <>
    <p className="briefing-note">{verified ? '원문 일부와 발행 시각을 확인했습니다.'
      : cited ? '검색에서 확인한 링크입니다.'
      : '원문과 발행 시각을 확인한 기록이 없습니다.'}</p>
    <div className="briefing-clocks">
      <span>{verified ? '발행 시각' : '보도에 적힌 시각'} <Clock value={publishedAt}/></span>
      {source.sourceReceivedAt && <span>원문을 받은 시각 <Clock value={source.sourceReceivedAt}/></span>}
    </div>
    {source.receivedByDataCutoff === false && <p className="briefing-note">뉴스 기준 시각 이후에 원문을 받았습니다.</p>}
  </>;
}

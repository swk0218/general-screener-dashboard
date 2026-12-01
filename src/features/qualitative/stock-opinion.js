const noDetail = {
  lead: '판단할 자료가 부족합니다.',
  next: '최근 실적과 가격을 확인해야 합니다.',
};

function storedNumber(match) {
  if (!match) return null;
  const value = Number(match.replaceAll(',', '').replace('−', '-'));
  return Number.isFinite(value) ? value : null;
}

function archivedTenxView(read) {
  const jointGrowth = read('joint_growth');
  const growth = read('growth');
  const latest = storedNumber((jointGrowth || growth)
    .match(/(?:최신|YoY) ([-+−]?\d+(?:\.\d+)?)%/)?.[1]);
  const trend = storedNumber((jointGrowth || growth)
    .match(/(?:중앙값|\d+Y CAGR) ([-+−]?\d+(?:\.\d+)?)%/)?.[1]);
  if (latest === null || trend === null) return noDetail;
  if (latest <= 0 || trend <= 0) return {
    lead: '성장세가 고르지 않습니다.',
    next: '다음 실적에서 매출이 다시 늘었는지 보세요.',
  };
  const shareGrowth = storedNumber(read('per_share_growth')
    .match(/^(?:.*매출총이익 \d+Y CAGR )?([-+−]?\d+(?:\.\d+)?)%$/)?.[1]);
  return {
    lead: '회사는 꾸준히 커졌습니다.',
    support: '회사 성장',
    next: shareGrowth < 0
      ? '주식 한 주에 해당하는 매출총이익은 줄었습니다.'
      : '다음엔 주식 한 주에 해당하는 이익도 늘었는지 보세요.',
  };
}

// These are the engine's published driver clauses. Older snapshots use a different format.
function tenxView(detail, read) {
  const growth = read('growth');
  const sales = storedNumber(growth.match(/연간 CAGR ([-+−]?[\d,.]+)%/)?.[1]);
  const grossProfit = storedNumber(growth.match(/GP CAGR ([-+−]?[\d,.]+)%/)?.[1]);
  if (sales === null || grossProfit === null) return archivedTenxView(read);
  if (sales <= 0 || grossProfit <= 0) return {
    lead: '꾸준히 크는 기업으로 보기엔 이릅니다.',
    next: '매출과 판매에서 남긴 이익이 함께 늘 때 다시 볼 만합니다.',
  };

  const growthSupport = {
    lead: grossProfit > sales ? '판매에서 남긴 이익이 매출보다 더 빠르게 늘었습니다.'
      : '매출과 판매에서 남긴 이익이 함께 늘었습니다.',
    support: '회사 성장',
  };
  const perShare = read('per_share_growth');
  const shareSales = storedNumber(perShare.match(/주당 매출 ([-+−]?[\d,.]+)%/)?.[1]);
  const shareGrossProfit = storedNumber(perShare.match(/주당 GP ([-+−]?[\d,.]+)%/)?.[1]);
  if (shareGrossProfit < 0 || shareSales < 0) return {
    ...growthSupport,
    next: shareGrossProfit < 0
      ? '최근 주식 한 주에 해당하는 매출총이익은 줄었습니다.'
      : '최근 주식 한 주에 해당하는 매출은 줄었습니다.',
  };

  const dimensions = detail.scoreBreakdown?.dimensions || [];
  const growthScore = dimensions.find(item => item.code === 'growth_score')?.value;
  const valueScore = dimensions.find(item => item.code === 'value_score')?.value;
  const priceDriver = read('price_exposure');
  if (priceDriver.includes('가격입력 결측 사전값 적용')) return {
    ...growthSupport,
    next: '가격도 매력적인지는 자료가 더 필요합니다.',
  };
  if (priceDriver && Number.isFinite(growthScore) && Number.isFinite(valueScore) && growthScore > valueScore) return {
    ...growthSupport,
    next: '주가가 매력적인지는 앞으로 얼마나 더 벌 수 있느냐에 달려 있습니다.',
  };
  return {
    ...growthSupport,
    next: '다음엔 실제로 남는 현금도 늘었는지 보세요.',
  };
}

function mlgView(read) {
  const outlook = read('growth_outlook');
  const sales = storedNumber(outlook.match(/매출 ([-+−]?[\d,.]+)%/)?.[1]);
  const eps = storedNumber(outlook.match(/EPS ([-+−]?[\d,.]+)%/)?.[1]);
  if (sales === null && eps === null) return noDetail;
  if ((sales !== null && sales <= 0) || (eps !== null && eps <= 0)) return {
    lead: eps !== null && eps <= 0 ? '이익이 늘 전망이 약합니다.' : '매출이 늘 전망이 약합니다.',
    next: '성장을 기대하고 서두르기엔 이릅니다.',
  };

  const growthLead = eps === null ? '매출이 늘 전망입니다.'
    : sales === null ? '이익이 늘 전망입니다.' : '매출과 이익이 함께 늘 전망입니다.';
  const support = eps !== null ? '이익 전망' : '매출 전망';
  const price = read('valuation').match(/12개월 FW PE ([\d,.]+)x vs 섹터 ([\d,.]+)x/);
  const multiple = storedNumber(price?.[1]);
  const sector = storedNumber(price?.[2]);
  if (eps > 0 && multiple > 0 && sector > 0 && multiple < sector) return {
    lead: '이익이 늘 전망이고, 밸류에이션도 매력적입니다.',
    support: '가격 매력과 이익 전망',
    next: '예상 이익을 기준으로 보면 같은 업종보다 주가가 낮습니다.',
  };
  if (multiple > 0 && sector > 0 && multiple > sector) return {
    lead: growthLead,
    support,
    next: '밸류에이션은 같은 업종보다 높은 편입니다.',
  };
  return {
    lead: growthLead,
    support,
    next: '이 성장에 비해 가격도 좋은지는 더 살펴볼 만합니다.',
  };
}

// Interpret published inputs for display. Score, recommendation and rank remain producer fields.
export function stockOpinion({ recommendation, detail, briefing, asOf }) {
  const read = code => detail.drivers.find(driver => driver.code === code)?.value || '';
  const core = !detail.hasRichDetail ? noDetail
    : recommendation.strategy === 'TENX' ? tenxView(detail, read) : mlgView(read);

  const cutoff = Date.parse(briefing?.dataAsOf);
  const runTime = Date.parse(asOf);
  const withinRun = cutoff <= runTime;
  const eligible = ['evaluated', 'cached', 'ready'].includes(briefing?.status)
    && recommendation.qualitative?.model !== 'not_used' && withinRun;
  const events = eligible
    ? briefing.events.filter(event => event.assessment.classified && !event.assessment.excluded) : [];
  const hasRisk = events.some(event => event.assessment.tone === 'negative');
  const retainedRisk = recommendation.strategy === 'MLG' && briefing?.legacyCopy
    && Number.isFinite(runTime) && (!briefing.dataAsOf || withinRun);
  if (hasRisk || retainedRisk) return {
    lead: hasRisk ? '사업 문제가 풀릴 때까지 보류입니다.' : '전에 드러난 문제가 풀렸는지 먼저 보세요.',
    explanation: core.support ? `문제가 풀리면 ${core.support}부터 다시 볼 만합니다.` : core.lead,
    usesAiEvidence: hasRisk,
  };
  const positiveEvent = events.some(event => event.assessment.tone === 'positive'
    && event.assessment.note !== '새 경제 변화 없음');
  const confirmedSupply = eligible && briefing.aiEvidence && recommendation.qualitative.ai_supply === 'eligible';
  if (core !== noDetail && !briefing?.claimCopy && (positiveEvent || confirmedSupply)) {
    const businessFact = positiveEvent ? '사업에 좋은 변화도 확인됐습니다.' : '외부 고객에게 AI를 공급하는 사업도 확인됐습니다.';
    return {
      lead: core.lead,
      explanation: `${core.next} ${businessFact}`,
      usesAiEvidence: true,
    };
  }
  return { lead: core.lead, explanation: core.next, usesAiEvidence: false };
}

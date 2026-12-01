const noDetail = {
  lead: '보관된 자료만으로는 투자 매력을 판단하기 어렵습니다.',
  next: '최근 실적과 가격을 함께 확인한 뒤 다시 볼 종목입니다.',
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
  const support = jointGrowth ? '매출과 매출총이익의 성장' : '매출 성장';
  if (latest <= 0 || trend <= 0) return {
    lead: '성장이 다시 이어지는지 먼저 볼 종목입니다.',
    next: `선정 당시 ${support}이 꾸준하지 않아 다음 실적에서 개선이 확인돼야 합니다.`,
  };
  const shareGrowth = storedNumber(read('per_share_growth')
    .match(/^(?:.*매출총이익 \d+Y CAGR )?([-+−]?\d+(?:\.\d+)?)%$/)?.[1]);
  return {
    lead: '성장이 주주 실적에 이어지는지 살펴볼 후보입니다.',
    support,
    next: shareGrowth < 0
      ? '사업은 커졌지만 주당 매출총이익이 줄어, 주당 성장이 회복되는지가 관건입니다.'
      : `선정 당시 ${support}이 이어졌고, 그 효과가 주당 이익과 현금으로도 나타나는지 확인할 만합니다.`,
  };
}

// These are the engine's published driver clauses. Older snapshots use a different format.
function tenxView(detail, read) {
  const growth = read('growth');
  const sales = storedNumber(growth.match(/연간 CAGR ([-+−]?[\d,.]+)%/)?.[1]);
  const grossProfit = storedNumber(growth.match(/GP CAGR ([-+−]?[\d,.]+)%/)?.[1]);
  if (sales === null || grossProfit === null) return archivedTenxView(read);
  if (sales <= 0 || grossProfit <= 0) return {
    lead: '성장이 회복되는지 먼저 볼 종목입니다.',
    next: '매출과 매출총이익이 함께 개선될 때 성장 후보로 다시 볼 만합니다.',
  };

  const growthSupport = {
    lead: '성장 후보로 눈여겨볼 만합니다.',
    support: '매출과 매출총이익의 성장',
  };
  const perShare = read('per_share_growth');
  const shareSales = storedNumber(perShare.match(/주당 매출 ([-+−]?[\d,.]+)%/)?.[1]);
  const shareGrossProfit = storedNumber(perShare.match(/주당 GP ([-+−]?[\d,.]+)%/)?.[1]);
  if (shareGrossProfit < 0 || shareSales < 0) return {
    ...growthSupport,
    lead: '주당 성장의 회복을 기다려 볼 종목입니다.',
    next: `사업은 커졌지만 ${shareGrossProfit < 0 ? '주당 매출총이익' : '주당 매출'}이 줄어, 성장의 효과가 주당 실적에도 나타나는지 확인해야 합니다.`,
  };

  const dimensions = detail.scoreBreakdown?.dimensions || [];
  const growthScore = dimensions.find(item => item.code === 'growth_score')?.value;
  const valueScore = dimensions.find(item => item.code === 'value_score')?.value;
  const priceDriver = read('price_exposure');
  if (priceDriver.includes('가격입력 결측 사전값 적용')) return {
    ...growthSupport,
    next: '사업이 커지고 있어 관심을 둘 만하며, 성장에 걸맞은 가격인지는 자료가 더 필요합니다.',
  };
  if (priceDriver && Number.isFinite(growthScore) && Number.isFinite(valueScore) && growthScore > valueScore) return {
    ...growthSupport,
    next: '매출과 매출총이익이 함께 커졌고, 이익 개선이 평가 당시 가격을 뒷받침하는지가 관건입니다.',
  };
  return {
    ...growthSupport,
    next: '사업 규모가 커지는 만큼 주당 이익과 현금 창출도 개선되는지 볼 필요가 있습니다.',
  };
}

function mlgView(read) {
  const outlook = read('growth_outlook');
  const sales = storedNumber(outlook.match(/매출 ([-+−]?[\d,.]+)%/)?.[1]);
  const eps = storedNumber(outlook.match(/EPS ([-+−]?[\d,.]+)%/)?.[1]);
  if (sales === null && eps === null) return noDetail;
  if ((sales !== null && sales <= 0) || (eps !== null && eps <= 0)) return {
    lead: '다음 실적을 확인한 뒤 다시 볼 후보입니다.',
    next: '매출과 이익이 함께 늘어날 전망이 아직 뚜렷하지 않아 성장 추정치의 개선이 필요합니다.',
  };

  const support = eps !== null ? '이익 성장 전망' : '매출 성장 전망';
  const price = read('valuation').match(/12개월 FW PE ([\d,.]+)x vs 섹터 ([\d,.]+)x/);
  const multiple = storedNumber(price?.[1]);
  const sector = storedNumber(price?.[2]);
  if (eps > 0 && multiple > 0 && sector > 0 && multiple < sector) return {
    lead: '우선 살펴볼 만한 후보입니다.',
    support: '이익 성장 전망과 업종 대비 낮은 이익배수',
    priority: true,
    next: '이익 성장 전망에 비해 업종 대비 가격 부담이 낮아, 다음 실적에서 이익 개선이 이어지는지가 관건입니다.',
  };
  if (multiple > 0 && sector > 0 && multiple > sector) return {
    lead: '실적을 확인한 뒤 검토할 후보입니다.',
    support,
    next: `${support}은 긍정적이지만 업종보다 높은 이익배수를 뒷받침하려면 실제 이익이 따라와야 합니다.`,
  };
  return {
    lead: '성장 전망을 지켜볼 만한 후보입니다.',
    support,
    next: `${support}이 실제 이익과 현금으로 이어지는지 확인이 필요합니다.`,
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
    lead: `${hasRisk ? '확인된 사업 위험' : '이전에 관찰한 사업 위험'}의 해소 여부를 먼저 볼 종목입니다.`,
    explanation: core.support ? `위험이 줄어들면 ${core.support}에 주목할 만합니다.` : core.lead,
    usesAiEvidence: hasRisk,
  };
  const positiveEvent = events.some(event => event.assessment.tone === 'positive'
    && event.assessment.note !== '새 경제 변화 없음');
  const confirmedSupply = eligible && briefing.aiEvidence && recommendation.qualitative.ai_supply === 'eligible';
  if (core !== noDetail && !briefing?.claimCopy && (positiveEvent || confirmedSupply)) {
    const businessFact = positiveEvent ? '확인된 사업 진전' : '확인된 AI 공급 사업';
    return {
      lead: core.support ? `${businessFact}까지 더해져 ${core.priority ? '우선 살펴볼 만한' : '눈여겨볼 만한'} 후보입니다.` : core.lead,
      explanation: core.support ? core.next : `${businessFact}이 실제 실적 회복으로 이어지는지 확인할 때입니다.`,
      usesAiEvidence: true,
    };
  }
  return { lead: core.lead, explanation: core.next, usesAiEvidence: false };
}

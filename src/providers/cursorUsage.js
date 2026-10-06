const API_BASE_URL = 'https://api2.cursor.sh';
const DASHBOARD_SERVICE = '/aiserver.v1.DashboardService';
const REST_USAGE_URL = 'https://cursor.com/api/usage';

function formatCursorPercent(value) {
  if (!Number.isFinite(value)) return '0.0%';
  return `${value.toFixed(1)}%`;
}

function formatDollars(value) {
  if (Number.isInteger(value) || Math.abs(value - Math.round(value)) < 0.005) return `$${Math.round(value)}`;
  return `$${value.toFixed(2)}`;
}

function formatBillingRange(start, end, locale) {
  if (!start || !end) return null;
  const opts = { month: 'short', day: 'numeric', timeZone: 'UTC' };
  return `${start.toLocaleDateString(locale, opts)} – ${end.toLocaleDateString(locale, opts)}`;
}

function sectionHeader(snapshot) {
  const planName = String(snapshot.planName || 'Pro').replace(/[\r\n]/g, ' ').trim();
  if (snapshot.accountKind === 'request-based' || snapshot.isTeam) return planName;
  return `Included in ${planName}`;
}

function collapsed(snapshot) {
  if (snapshot.accountKind === 'request-based' && snapshot.requestsUsed !== null && snapshot.requestsLimit !== null) {
    return `${snapshot.requestsUsed}/${snapshot.requestsLimit}`;
  }
  if (snapshot.isTeam && snapshot.totalUsedDollars !== null) return formatDollars(snapshot.totalUsedDollars);
  const auto = snapshot.autoPercentUsed;
  const api = snapshot.apiPercentUsed;
  if (auto !== null && api !== null) return `Grok ${formatCursorPercent(auto)} · API ${formatCursorPercent(api)}`;
  return formatCursorPercent(snapshot.totalPercentUsed);
}

function totalLabel(snapshot) {
  if (snapshot.accountKind === 'request-based' && snapshot.requestsUsed !== null && snapshot.requestsLimit !== null) {
    return `Requests ${snapshot.requestsUsed} / ${snapshot.requestsLimit}`;
  }
  if (snapshot.isTeam && snapshot.totalUsedDollars !== null && snapshot.totalLimitDollars !== null) {
    return `Total ${formatDollars(snapshot.totalUsedDollars)} / ${formatDollars(snapshot.totalLimitDollars)}`;
  }
  return `Total ${formatCursorPercent(snapshot.totalPercentUsed)}`;
}

function cursorUsageView(snapshot, locale) {
  const blocks = [
    { kind: 'title', text: sectionHeader(snapshot) },
    { kind: 'bar', label: totalLabel(snapshot), percent: snapshot.totalPercentUsed }
  ];
  if (snapshot.accountKind !== 'request-based') {
    const auto = snapshot.autoPercentUsed;
    const api = snapshot.apiPercentUsed;
    if (auto !== null && api !== null) {
      blocks.push({ kind: 'text', text: `${formatCursorPercent(auto)} Auto and ${formatCursorPercent(api)} API used` });
    }
    if (auto !== null) blocks.push({ kind: 'bar', label: `Auto + Composer ${formatCursorPercent(auto)}`, percent: auto });
    if (api !== null) blocks.push({ kind: 'bar', label: `API ${formatCursorPercent(api)}`, percent: api });
  }
  if (snapshot.onDemandLimitDollars !== null && snapshot.onDemandUsedDollars !== null) {
    const used = formatDollars(snapshot.onDemandUsedDollars);
    const limit = formatDollars(snapshot.onDemandLimitDollars);
    const percent = snapshot.onDemandLimitDollars > 0
      ? snapshot.onDemandUsedDollars / snapshot.onDemandLimitDollars * 100
      : 0;
    blocks.push({ kind: 'bar', label: `On-Demand ${used} / ${limit}`, percent });
  }
  const billing = formatBillingRange(snapshot.billingCycleStart, snapshot.billingCycleEnd, locale);
  if (billing) blocks.push({ kind: 'text', text: billing });
  return { headline: collapsed(snapshot), levelPercent: snapshot.totalPercentUsed, blocks };
}

function finiteOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function centsToDollars(cents) {
  return cents / 100;
}

function parseUnixMs(value) {
  if (!value) return null;
  const ms = Number(value);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms);
}

function normalizePlanName(planName) {
  return String(planName || '').trim().toLowerCase();
}

function isTeamPlanName(planName) {
  const normalized = normalizePlanName(planName);
  return normalized === 'team' || normalized === 'enterprise' || normalized === 'business';
}

function isTeamAccount(planName, spend) {
  if (isTeamPlanName(planName)) return true;
  if (spend?.limitType === 'team') return true;
  const pooled = finiteOrNull(spend?.pooledLimit);
  return pooled !== null && pooled > 0;
}

function computePlanUsedCents(planUsage) {
  const totalSpend = finiteOrNull(planUsage.totalSpend);
  if (totalSpend !== null) return totalSpend;
  const includedSpend = finiteOrNull(planUsage.includedSpend);
  if (includedSpend !== null) return includedSpend;
  const limit = finiteOrNull(planUsage.limit);
  const remaining = finiteOrNull(planUsage.remaining);
  if (limit !== null && remaining !== null) return limit - remaining;
  return null;
}

function computeTotalPercent(planUsage, planUsedCents, limitCents) {
  const direct = finiteOrNull(planUsage.totalPercentUsed);
  if (direct !== null) return direct;
  if (planUsedCents !== null && limitCents !== null && limitCents > 0) return planUsedCents / limitCents * 100;
  const includedSpend = finiteOrNull(planUsage.includedSpend);
  const limit = finiteOrNull(planUsage.limit);
  if (includedSpend !== null && limit !== null && limit > 0) return includedSpend / limit * 100;
  return 0;
}

function parseOnDemand(spend, isTeam) {
  if (!spend) return { onDemandUsedDollars: null, onDemandLimitDollars: null };
  if (isTeam) {
    const pooledLimit = finiteOrNull(spend.pooledLimit);
    const pooledRemaining = finiteOrNull(spend.pooledRemaining);
    if (pooledLimit !== null && pooledLimit > 0) {
      const used = pooledLimit - (pooledRemaining ?? 0);
      return {
        onDemandUsedDollars: centsToDollars(used),
        onDemandLimitDollars: centsToDollars(pooledLimit)
      };
    }
  }
  const individualLimit = finiteOrNull(spend.individualLimit);
  const individualUsed = finiteOrNull(spend.individualUsed);
  if (individualLimit !== null && individualLimit > 0) {
    return {
      onDemandUsedDollars: centsToDollars(individualUsed ?? 0),
      onDemandLimitDollars: centsToDollars(individualLimit)
    };
  }
  return { onDemandUsedDollars: null, onDemandLimitDollars: null };
}

function needsRequestBasedFallback(raw, planName) {
  if (raw.enabled === false) return false;
  const normalized = normalizePlanName(planName);
  const planUsage = raw.planUsage;
  const hasPlanUsage = !!planUsage;
  const limitCents = hasPlanUsage ? finiteOrNull(planUsage.limit) : null;
  const hasPlanUsageLimit = limitCents !== null && limitCents > 0;
  const hasTotalUsagePercent = hasPlanUsage && finiteOrNull(planUsage.totalPercentUsed) !== null;
  if ((!hasPlanUsage || !hasPlanUsageLimit) && (normalized === 'enterprise' || normalized === 'team')) return true;
  if (hasPlanUsage && !hasPlanUsageLimit && !hasTotalUsagePercent) return true;
  return false;
}

function plainPlanName(planName) {
  const cleaned = String(planName || 'Pro').replace(/[\r\n]/g, ' ').trim();
  return cleaned.slice(0, 80) || 'Pro';
}

function parseConnectUsage(raw, planName) {
  const planUsage = raw.planUsage ?? {};
  const spend = raw.spendLimitUsage;
  const isTeam = isTeamAccount(planName, spend);
  const limitCents = finiteOrNull(planUsage.limit);
  const planUsedCents = computePlanUsedCents(planUsage);
  const totalPercentUsed = computeTotalPercent(planUsage, planUsedCents, limitCents);
  const onDemand = parseOnDemand(spend, isTeam);
  let totalUsedDollars = null;
  let totalLimitDollars = null;
  if (isTeam && planUsedCents !== null && limitCents !== null && limitCents > 0) {
    totalUsedDollars = centsToDollars(planUsedCents);
    totalLimitDollars = centsToDollars(limitCents);
  }
  return {
    planName: plainPlanName(planName),
    accountKind: isTeam ? 'team' : 'individual',
    totalPercentUsed,
    totalUsedDollars,
    totalLimitDollars,
    requestsUsed: null,
    requestsLimit: null,
    autoPercentUsed: finiteOrNull(planUsage.autoPercentUsed),
    apiPercentUsed: finiteOrNull(planUsage.apiPercentUsed),
    onDemandUsedDollars: onDemand.onDemandUsedDollars,
    onDemandLimitDollars: onDemand.onDemandLimitDollars,
    billingCycleStart: parseUnixMs(raw.billingCycleStart),
    billingCycleEnd: parseUnixMs(raw.billingCycleEnd),
    isTeam
  };
}

function parseRequestBasedUsage(raw, planName) {
  const gpt4 = raw['gpt-4'];
  const requestsLimit = finiteOrNull(gpt4?.maxRequestUsage);
  const requestsUsed = finiteOrNull(gpt4?.numRequests) ?? 0;
  if (requestsLimit === null || requestsLimit <= 0) return null;
  const cycleStart = raw.startOfMonth ? parseUnixMs(raw.startOfMonth) : null;
  return {
    planName: plainPlanName(planName),
    accountKind: 'request-based',
    totalPercentUsed: requestsUsed / requestsLimit * 100,
    totalUsedDollars: null,
    totalLimitDollars: null,
    requestsUsed,
    requestsLimit,
    autoPercentUsed: null,
    apiPercentUsed: null,
    onDemandUsedDollars: null,
    onDemandLimitDollars: null,
    billingCycleStart: cycleStart,
    billingCycleEnd: cycleStart ? new Date(cycleStart.getTime() + 30 * 24 * 60 * 60 * 1000) : null,
    isTeam: isTeamPlanName(planName)
  };
}

function connectHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'Connect-Protocol-Version': '1'
  };
}

async function postJson(url, token, fetchImpl) {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: connectHeaders(token),
    body: '{}'
  });
  if (!response.ok) throw new Error(`A API do Cursor respondeu ${response.status}.`);
  return response.json();
}

async function fetchRequestBasedUsage(token, fetchImpl, sessionCookie) {
  const session = sessionCookie(token);
  if (!session) return null;
  const response = await fetchImpl(`${REST_USAGE_URL}?user=${encodeURIComponent(session.userId)}`, {
    method: 'GET',
    headers: { Cookie: `WorkosCursorSessionToken=${session.cookie}` }
  });
  if (!response.ok) return null;
  return response.json();
}

async function fetchUsageSnapshot(token, fetchImpl, sessionCookie) {
  const usageUrl = `${API_BASE_URL}${DASHBOARD_SERVICE}/GetCurrentPeriodUsage`;
  const planUrl = `${API_BASE_URL}${DASHBOARD_SERVICE}/GetPlanInfo`;
  const usageRaw = await postJson(usageUrl, token, fetchImpl);
  const planRaw = await postJson(planUrl, token, fetchImpl).catch(() => ({ planInfo: { planName: 'Pro+' } }));
  const planName = planRaw.planInfo?.planName?.trim() || 'Pro+';
  if (needsRequestBasedFallback(usageRaw, planName)) {
    const requestRaw = await fetchRequestBasedUsage(token, fetchImpl, sessionCookie);
    if (requestRaw) {
      const requestSnapshot = parseRequestBasedUsage(requestRaw, planName);
      if (requestSnapshot) return requestSnapshot;
    }
    throw new Error('Não foi possível ler o uso da conta de equipe ou enterprise.');
  }
  if (usageRaw.enabled === false || !usageRaw.planUsage) {
    throw new Error('Nenhuma assinatura ativa do Cursor.');
  }
  const snapshot = parseConnectUsage(usageRaw, planName);
  if (snapshot.isTeam && snapshot.totalLimitDollars === null) {
    const requestRaw = await fetchRequestBasedUsage(token, fetchImpl, sessionCookie);
    if (requestRaw) {
      const requestSnapshot = parseRequestBasedUsage(requestRaw, planName);
      if (requestSnapshot) return requestSnapshot;
    }
    throw new Error('A API do Cursor não informou os limites da equipe.');
  }
  return snapshot;
}

module.exports = {
  cursorUsageView,
  parseConnectUsage,
  parseRequestBasedUsage,
  needsRequestBasedFallback,
  fetchUsageSnapshot,
  API_BASE_URL,
  DASHBOARD_SERVICE
};

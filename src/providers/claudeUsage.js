const { ClaudeAuthError } = require('./claudeAuth');
const { remainingDurationLabel } = require('../usage');
const { formatPercent, labeledQuotas } = require('../usageView');

const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
const OAUTH_BETA = 'oauth-2025-04-20';
const WINDOWS = [
  { key: 'five_hour', name: '5h', headline: true },
  { key: 'seven_day', name: '1sem', headline: true },
  { key: 'seven_day_opus', name: 'Opus 1sem', headline: false },
  { key: 'seven_day_sonnet', name: 'Sonnet 1sem', headline: false }
];

function finiteOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseResetSeconds(value) {
  if (typeof value !== 'string' || !value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms / 1000 : null;
}

function clampPercent(value) {
  return Math.max(0, Math.min(100, value));
}

function scopedQuotas(raw) {
  if (!Array.isArray(raw?.limits)) return [];
  return raw.limits
    .filter((limit) => limit?.kind === 'weekly_scoped' && finiteOrNull(limit.percent) !== null)
    .map((limit) => ({ limit, scope: limit.scope?.model?.display_name || limit.scope?.surface?.display_name }))
    .filter(({ scope }) => typeof scope === 'string' && scope.trim())
    .map(({ limit, scope }) => ({
      name: `${scope.replace(/[\r\n]/g, ' ').trim().slice(0, 40)} 1sem`,
      headline: false,
      percent: clampPercent(limit.percent),
      resetsAt: parseResetSeconds(limit.resets_at)
    }));
}

function claudeQuotas(raw) {
  const quotas = WINDOWS
    .map((window) => ({ ...window, value: raw?.[window.key] }))
    .filter(({ value }) => finiteOrNull(value?.utilization) !== null)
    .map(({ name, headline, value }) => ({
      name,
      headline,
      percent: clampPercent(value.utilization),
      resetsAt: parseResetSeconds(value.resets_at)
    }));
  const names = new Set(quotas.map((quota) => quota.name));
  return [...quotas, ...scopedQuotas(raw).filter((quota) => !names.has(quota.name))];
}

function formatCents(cents) {
  return `$${(cents / 100).toFixed(2)}`;
}

function extraUsageBlock(extra) {
  if (!extra?.is_enabled) return null;
  const limit = finiteOrNull(extra.monthly_limit);
  const used = finiteOrNull(extra.used_credits);
  if (limit === null || limit <= 0 || used === null) return null;
  return {
    kind: 'bar',
    label: `Uso extra ${formatCents(used)} / ${formatCents(limit)}`,
    percent: used / limit * 100
  };
}

function planTitle(subscriptionType) {
  const plan = String(subscriptionType || '').replace(/[\r\n]/g, ' ').trim().slice(0, 40);
  if (!plan) return 'Claude Code';
  return `Claude ${plan.charAt(0).toUpperCase()}${plan.slice(1)}`;
}

function claudeUsageView(raw, { subscriptionType, locale, now = Date.now() } = {}) {
  const title = planTitle(subscriptionType);
  const quotas = claudeQuotas(raw);
  const main = quotas.filter((quota) => quota.headline);
  if (!main.length) {
    return {
      headline: 'sem dados',
      levelPercent: 0,
      blocks: [
        { kind: 'title', text: title },
        { kind: 'text', text: 'A API do Claude não retornou limites de uso.' }
      ]
    };
  }

  const view = labeledQuotas({ title, quotas: main });
  for (const quota of quotas.filter((item) => !item.headline)) {
    view.blocks.push({ kind: 'bar', label: `${quota.name} ${formatPercent(quota.percent)}`, percent: quota.percent });
  }
  const extra = extraUsageBlock(raw.extra_usage);
  if (extra) view.blocks.push(extra);
  const footer = quotas.filter((quota) => quota.resetsAt !== null).map((quota) => {
    const when = new Date(quota.resetsAt * 1000).toLocaleString(locale);
    return `${quota.name}: resta ${remainingDurationLabel(quota, now)}; renova em ${when}`;
  }).join('\n');
  if (footer) view.blocks.push({ kind: 'text', text: footer });
  return view;
}

async function fetchClaudeUsage(token, fetchImpl) {
  const response = await fetchImpl(USAGE_URL, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      'anthropic-beta': OAUTH_BETA
    }
  });
  if (response.status === 401 || response.status === 403) {
    throw new ClaudeAuthError('A sessão do Claude Code expirou. Abra o Claude Code para renová-la.');
  }
  if (!response.ok) throw new Error(`A API do Claude respondeu ${response.status}.`);
  return response.json();
}

module.exports = { claudeUsageView, fetchClaudeUsage, USAGE_URL };

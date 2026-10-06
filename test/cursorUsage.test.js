const assert = require('node:assert/strict');
const test = require('node:test');
const { deriveTrackColor, meterLevel, renderMeterMarkdown } = require('../src/usageView');
const {
  cursorUsageView,
  parseConnectUsage,
  parseRequestBasedUsage,
  needsRequestBasedFallback,
  fetchUsageSnapshot
} = require('../src/providers/cursorUsage');

function individualRaw() {
  return {
    enabled: true,
    billingCycleStart: Date.parse('2026-10-01T00:00:00Z'),
    billingCycleEnd: Date.parse('2026-11-01T00:00:00Z'),
    planUsage: {
      limit: 2000,
      totalSpend: 360,
      totalPercentUsed: 18,
      autoPercentUsed: 12,
      apiPercentUsed: 6,
      includedSpend: 360,
      remaining: 1640
    },
    spendLimitUsage: {
      individualLimit: 5000,
      individualUsed: 400
    }
  };
}

test('renders the Cursor meter label and progress bars', () => {
  const snapshot = parseConnectUsage(individualRaw(), 'Pro+');
  const view = cursorUsageView(snapshot, 'en-US');
  assert.equal(view.headline, 'Grok 12.0% · API 6.0%');
  assert.equal(meterLevel(view.levelPercent), null);
  assert.equal(deriveTrackColor('#3b82f6'), '#2c508a');

  const markdown = renderMeterMarkdown(view, new Date('2026-10-06T14:05:03Z'), 'en-US');
  assert.match(markdown, /\*\*Included in Pro\+\*\*/);
  assert.match(markdown, /Total 18\.0%/);
  assert.match(markdown, /12\.0% Auto and 6\.0% API used/);
  assert.match(markdown, /Auto \+ Composer 12\.0%/);
  assert.match(markdown, /On-Demand \$4 \/ \$50/);
  assert.match(markdown, /Oct\s1\s[–-]\sNov\s1/);
  assert.match(markdown, /Updated .+ · click to refresh/);
  assert.match(markdown, /<sub style="line-height:1;">/);
  const fills = [...markdown.matchAll(/color:#3b82f6;">(▓*)<\/span>/g)].map((match) => match[1].length);
  assert.deepEqual(fills, [6, 4, 2, 3]);
});

test('escapes plan names before putting them in the tooltip', () => {
  const view = cursorUsageView(parseConnectUsage(individualRaw(), '<img src=x>'));
  const markdown = renderMeterMarkdown(view);
  assert.match(markdown, /Included in &lt;img src=x&gt;/);
  assert.doesNotMatch(markdown, /<img/);
});

test('uses team dollars and request counts in the collapsed label', () => {
  const team = parseConnectUsage({
    planUsage: { limit: 10000, totalSpend: 2500, totalPercentUsed: 25, autoPercentUsed: 10, apiPercentUsed: 15 },
    spendLimitUsage: { limitType: 'team', pooledLimit: 20000, pooledRemaining: 15000 }
  }, 'Team');
  assert.equal(team.accountKind, 'team');
  assert.equal(team.totalUsedDollars, 25);
  assert.equal(team.onDemandUsedDollars, 50);
  assert.equal(cursorUsageView(team).headline, '$25');
  assert.equal(meterLevel(96), 'error');
  assert.equal(meterLevel(80), 'warning');

  const requests = parseRequestBasedUsage({
    'gpt-4': { maxRequestUsage: 500, numRequests: 42 },
    startOfMonth: Date.parse('2026-10-01T00:00:00Z')
  }, 'Enterprise');
  assert.equal(requests.accountKind, 'request-based');
  assert.equal(cursorUsageView(requests).headline, '42/500');
  assert.equal(needsRequestBasedFallback({ enabled: true, planUsage: {} }, 'Enterprise'), true);
});

test('falls back to request usage for enterprise plans without a spend limit', async () => {
  const calls = [];
  const snapshot = await fetchUsageSnapshot('header.payload.sig', async (url) => {
    calls.push(String(url));
    if (String(url).includes('GetPlanInfo')) {
      return { ok: true, json: async () => ({ planInfo: { planName: 'Enterprise' } }) };
    }
    if (String(url).includes('GetCurrentPeriodUsage')) {
      return { ok: true, json: async () => ({ enabled: true, planUsage: {} }) };
    }
    return {
      ok: true,
      json: async () => ({ 'gpt-4': { maxRequestUsage: 500, numRequests: 42 }, startOfMonth: Date.parse('2026-10-01T00:00:00Z') })
    };
  }, () => ({ userId: 'user_123', cookie: 'user_123%3A%3Atoken' }));

  assert.equal(snapshot.requestsUsed, 42);
  assert.equal(snapshot.requestsLimit, 500);
  assert.ok(calls.some((url) => url.includes('cursor.com/api/usage')));
});

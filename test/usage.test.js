const assert = require('node:assert/strict');
const test = require('node:test');
const { codexUsageView } = require('../src/usage');

test('shows Codex windows like the usage meter', () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);
  const result = {
    rateLimitsByLimitId: {
      codex: {
        primary: { usedPercent: 38.47, windowDurationMins: 300, resetsAt: (now + 209 * 60000) / 1000 },
        secondary: { usedPercent: 10.45, windowDurationMins: 10080, resetsAt: (now + 2 * 86400000) / 1000 }
      }
    }
  };
  const formatted = codexUsageView(result, 'pt-BR', now);
  assert.equal(formatted.headline, '5h 38% · 1sem 10%');
  assert.equal(formatted.levelPercent, 38.47);
  assert.deepEqual(formatted.blocks.filter((block) => block.kind === 'bar').map((block) => block.label), ['5h 38%', '1sem 10%']);
  assert.match(formatted.blocks.at(-1).text, /resta 3h29min/);
  assert.match(formatted.blocks.at(-1).text, /resta 2d/);
});

test('falls back to the single bucket and handles missing data', () => {
  assert.equal(codexUsageView({ rateLimits: { primary: { usedPercent: 101, windowDurationMins: 15 } } }).headline, '15min 100%');
  assert.equal(codexUsageView({ rateLimits: { primary: { usedPercent: 25, windowDurationMins: 15 } } }).headline, '15min 25%');
  assert.equal(codexUsageView({ rateLimits: { primary: { usedPercent: 38.4, windowDurationMins: 15 } } }).headline, '15min 38%');
  assert.equal(codexUsageView({}).headline, 'sem dados');
});

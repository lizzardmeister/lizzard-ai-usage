const assert = require('node:assert/strict');
const test = require('node:test');
const { formatCopilotUsage } = require('../src/providers/githubCopilot');

test('formats Copilot credits as a meter', () => {
  const formatted = formatCopilotUsage(
    { usageItems: [{ grossQuantity: 1234 }] },
    3200,
    new Date('2026-09-29T12:00:00Z')
  );
  assert.equal(formatted.headline, '1234/3200');
  assert.equal(formatted.blocks.find((block) => block.kind === 'bar').percent, 1234 / 3200 * 100);
  assert.match(formatted.blocks.at(-1).text, /Próximo ciclo: 01\/10\/2026/);
});

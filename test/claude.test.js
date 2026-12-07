const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const { ClaudeCodeSource } = require('../src/providers/claudeCode');
const {
  claudeCredentialsPath,
  parseClaudeCredentials,
  readClaudeCredentials,
  isCredentialExpired
} = require('../src/providers/claudeAuth');
const { claudeUsageView, USAGE_URL } = require('../src/providers/claudeUsage');

const NOW = Date.parse('2026-10-06T12:00:00Z');

function fakeVsCode(extensions = {}) {
  return {
    extensions: { getExtension: (id) => extensions[id] }
  };
}

function usageResponse() {
  return {
    five_hour: { utilization: 38.47, resets_at: new Date(NOW + 209 * 60000).toISOString() },
    seven_day: { utilization: 10.45, resets_at: new Date(NOW + 2 * 86400000).toISOString() },
    seven_day_opus: { utilization: 4, resets_at: null },
    seven_day_sonnet: null,
    extra_usage: { is_enabled: true, monthly_limit: 5000, used_credits: 1250, utilization: 25 },
    limits: [
      { kind: 'session', percent: 38, resets_at: new Date(NOW + 209 * 60000).toISOString(), scope: null },
      {
        kind: 'weekly_scoped',
        percent: 7,
        resets_at: new Date(NOW + 2 * 86400000).toISOString(),
        scope: { model: { id: null, display_name: 'Fable' }, surface: null }
      },
      {
        kind: 'weekly_scoped',
        percent: 99,
        resets_at: null,
        scope: { model: { id: null, display_name: 'Opus' }, surface: null }
      }
    ]
  };
}

test('reads Claude Code credentials from the config directory', async () => {
  const credentials = JSON.stringify({
    claudeAiOauth: { accessToken: ' sk-ant-oat01-abc ', expiresAt: NOW + 3600000, subscriptionType: 'max' }
  });
  const reads = [];
  const parsed = await readClaudeCredentials({
    env: { CLAUDE_CONFIG_DIR: '/custom/claude' },
    homedir: '/home/user',
    platform: 'linux',
    readFile: async (file) => {
      reads.push(file);
      return credentials;
    }
  });
  assert.deepEqual(reads, [path.join('/custom/claude', '.credentials.json')]);
  assert.deepEqual(parsed, { accessToken: 'sk-ant-oat01-abc', expiresAt: NOW + 3600000, subscriptionType: 'max' });
  assert.equal(claudeCredentialsPath({}, '/home/user'), path.join('/home/user', '.claude', '.credentials.json'));
});

test('falls back to the keychain when the credentials file is missing', async () => {
  const missing = Object.assign(new Error('missing'), { code: 'ENOENT' });
  const parsed = await readClaudeCredentials({
    env: {},
    homedir: '/Users/me',
    platform: 'darwin',
    readFile: async () => { throw missing; },
    readKeychain: async (platform) => (platform === 'darwin' ? { accessToken: 'from-keychain' } : null)
  });
  assert.equal(parsed.accessToken, 'from-keychain');
});

test('rejects credentials without an OAuth access token', () => {
  assert.equal(parseClaudeCredentials('not json'), null);
  assert.equal(parseClaudeCredentials(JSON.stringify({ claudeAiOauth: { accessToken: '' } })), null);
  assert.equal(isCredentialExpired({ expiresAt: NOW - 1 }, () => NOW), true);
  assert.equal(isCredentialExpired({ expiresAt: NOW + 3600000 }, () => NOW), false);
  assert.equal(isCredentialExpired({ expiresAt: null }, () => NOW), false);
});

test('formats Claude windows like the Codex meter, with model and extra bars', () => {
  const view = claudeUsageView(usageResponse(), { subscriptionType: 'max', now: NOW });
  assert.equal(view.headline, '5h 38% · 1sem 10%');
  assert.equal(view.levelPercent, 38.47);
  assert.equal(view.blocks[0].text, 'Claude Max');
  assert.equal(view.blocks.some((block) => block.label === 'Opus 1sem 4%'), true);
  assert.equal(view.blocks.some((block) => block.label === 'Opus 1sem 99%'), false);
  assert.equal(view.blocks.some((block) => block.label === 'Fable 1sem 7%' && block.percent === 7), true);
  assert.match(view.blocks.at(-1).text, /Fable 1sem: resta 2d/);
  assert.equal(view.blocks.some((block) => block.label === 'Uso extra $12.50 / $50.00' && block.percent === 25), true);
  assert.match(view.blocks.at(-1).text, /5h: resta 3h29min/);
  assert.doesNotMatch(view.blocks.at(-1).text, /Opus/);
});

test('shows no data when the API returns no main windows', () => {
  const view = claudeUsageView({ seven_day_opus: { utilization: 5 } }, { now: NOW });
  assert.equal(view.headline, 'sem dados');
  assert.equal(view.blocks[0].text, 'Claude Code');
});

test('Claude Code reads usage with the local OAuth session', async () => {
  const token = 'sk-ant-oat01-secret';
  const calls = [];
  const source = new ClaudeCodeSource(fakeVsCode({ 'anthropic.claude-code': {} }), {
    now: () => NOW,
    existsSync: () => false,
    readCredentials: async () => ({ accessToken: token, expiresAt: NOW + 3600000, subscriptionType: 'pro' }),
    fetch: async (url, options) => {
      calls.push({ url: String(url), headers: options.headers });
      return { ok: true, status: 200, json: async () => usageResponse() };
    }
  });

  assert.equal(source.isAvailable(), true);
  const view = await source.readUsage();
  assert.equal(view.headline, '5h 38% · 1sem 10%');
  assert.equal(view.blocks[0].text, 'Claude Pro');
  assert.equal(calls[0].url, USAGE_URL);
  assert.equal(calls[0].headers.Authorization, `Bearer ${token}`);
  assert.equal(calls[0].headers['anthropic-beta'], 'oauth-2025-04-20');
  assert.equal(JSON.stringify(view).includes(token), false);
});

test('reports a missing or expired session instead of calling the API', async () => {
  let called = false;
  const options = (credentials) => ({
    now: () => NOW,
    existsSync: () => false,
    readCredentials: async () => credentials,
    fetch: async () => {
      called = true;
      throw new Error('network');
    }
  });
  const missing = new ClaudeCodeSource(fakeVsCode(), options(null));
  assert.equal(missing.isAvailable(), false);
  await assert.rejects(() => missing.readUsage(), (error) => {
    assert.equal(error.code, 'CLAUDE_AUTH');
    assert.match(error.message, /Sessão do Claude Code não encontrada/);
    return true;
  });
  const expired = new ClaudeCodeSource(fakeVsCode(), options({ accessToken: 'old', expiresAt: NOW - 1 }));
  await assert.rejects(() => expired.readUsage(), /expirou/);
  assert.equal(called, false);
});

test('maps a rejected token to a session error', async () => {
  const source = new ClaudeCodeSource(fakeVsCode(), {
    now: () => NOW,
    readCredentials: async () => ({ accessToken: 'revoked', expiresAt: null }),
    fetch: async () => ({ ok: false, status: 401, json: async () => ({}) })
  });
  await assert.rejects(() => source.readUsage(), (error) => error.code === 'CLAUDE_AUTH');
});

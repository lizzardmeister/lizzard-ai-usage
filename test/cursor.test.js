const assert = require('node:assert/strict');
const test = require('node:test');
const { CursorSource } = require('../src/providers/cursor');

function jwt(payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.sig`;
}

function fakeVsCode(appName) {
  return {
    env: { appName, remoteName: undefined },
    workspace: {
      getConfiguration: () => ({
        get: (_key, fallback) => fallback
      })
    },
    ThemeColor: class ThemeColor {
      constructor(id) { this.id = id; }
    },
    MarkdownString: class MarkdownString {
      constructor(value, supportThemeIcons) {
        this.value = value;
        this.supportThemeIcons = supportThemeIcons;
      }
      appendMarkdown(extra) { this.value += extra; }
    }
  };
}

function usageResponse() {
  return {
    enabled: true,
    billingCycleStart: Date.parse('2026-10-01T00:00:00Z'),
    billingCycleEnd: Date.parse('2026-11-01T00:00:00Z'),
    planUsage: {
      limit: 2000,
      totalSpend: 360,
      totalPercentUsed: 18,
      autoPercentUsed: 12,
      apiPercentUsed: 6
    },
    spendLimitUsage: { individualLimit: 5000, individualUsed: 400 }
  };
}

test('Cursor is active inside Cursor and shows the meter', async () => {
  const token = jwt({ exp: 9999999999, sub: 'auth0|user_123' });
  const calls = [];
  const source = new CursorSource(fakeVsCode('Cursor'), {
    get: async () => token,
    store: async () => {},
    delete: async () => {}
  }, {
    dbPaths: [],
    now: () => Date.parse('2026-10-06T14:05:03Z'),
    fetch: async (url, options) => {
      calls.push({ url: String(url), authorization: options.headers?.Authorization });
      if (String(url).includes('GetPlanInfo')) {
        return { ok: true, json: async () => ({ planInfo: { planName: 'Pro+' } }) };
      }
      return { ok: true, json: async () => usageResponse() };
    }
  });

  assert.equal(source.isActiveChat(), true);
  assert.equal(await source.isAvailable(), true);
  const view = await source.readUsage();
  assert.equal(view.headline, 'Grok 12.0% · API 6.0%');
  assert.equal(view.blocks.some((block) => block.label?.includes('Auto + Composer')), true);
  assert.equal(view.blocks.some((block) => block.label?.includes('API 6.0%')), true);
  assert.equal(calls[0].authorization, `Bearer ${token}`);
  assert.equal(JSON.stringify(view).includes(token), false);
});

test('reports a missing session instead of calling the API', async () => {
  let called = false;
  const source = new CursorSource(fakeVsCode('Visual Studio Code'), {
    get: async () => null,
    store: async () => {},
    delete: async () => {}
  }, {
    dbPaths: [],
    fetch: async () => {
      called = true;
      throw new Error('network');
    }
  });
  assert.equal(source.isActiveChat(), false);
  assert.equal(await source.isAvailable(), false);
  await assert.rejects(() => source.readUsage(), (error) => {
    assert.equal(error.code, 'CURSOR_AUTH');
    assert.match(error.message, /Sessão do Cursor não encontrada/);
    return true;
  });
  assert.equal(called, false);
});

const assert = require('node:assert/strict');
const test = require('node:test');
const { mkdtempSync, rmSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  normalizeStoredToken,
  isTokenExpired,
  buildWorkosSessionCookie,
  enumerateStateDbPaths,
  readAuthDatabase,
  resolveAccessToken,
  formatAuthFailureMessage,
  loadDatabaseSync
} = require('../src/providers/cursorAuth');

function jwt(payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.sig`;
}

test('normalizes stored tokens and session cookies', () => {
  assert.equal(normalizeStoredToken('  "abc"  '), 'abc');
  assert.equal(normalizeStoredToken(''), null);
  const token = jwt({ sub: 'auth0|user_123', exp: 9999999999 });
  assert.equal(isTokenExpired(token, Date.now()), false);
  assert.equal(isTokenExpired(jwt({ exp: 1 }), Date.now()), true);
  assert.deepEqual(buildWorkosSessionCookie(token), {
    userId: 'user_123',
    cookie: `user_123%3A%3A${token}`
  });
});

test('prefers a valid secret token and refreshes an expired database token', async () => {
  const fresh = jwt({ exp: 9999999999 });
  const expired = jwt({ exp: 1 });
  const cache = {};
  const secret = await resolveAccessToken({
    cache,
    readSecret: async () => fresh,
    readSqlite: async () => {
      throw new Error('sqlite should not be read');
    },
    fetchImpl: async () => {
      throw new Error('refresh should not run');
    }
  });
  assert.equal(secret, fresh);
  assert.equal(cache.source, 'secret');

  const refreshed = jwt({ exp: 9999999999, sub: 'auth0|user_123' });
  let refreshBody;
  const next = await resolveAccessToken({
    cache: {},
    readSecret: async () => null,
    readSqlite: async () => ({ accessToken: expired, refreshToken: 'refresh-1' }),
    fetchImpl: async (url, options) => {
      assert.equal(url, 'https://api2.cursor.sh/oauth/token');
      refreshBody = JSON.parse(options.body);
      return { ok: true, json: async () => ({ access_token: refreshed }) };
    }
  });
  assert.equal(next, refreshed);
  assert.equal(refreshBody.grant_type, 'refresh_token');
  assert.equal(refreshBody.refresh_token, 'refresh-1');
  assert.equal(refreshBody.client_id, 'KbZUR41cY7W6zRSdpSUJ7I7mLYBKOCmB');
});

test('explains a missing Cursor session without printing tokens', () => {
  const message = formatAuthFailureMessage({
    sqliteAccessToken: false,
    secretStorageToken: false,
    stateDbExists: false,
    stateDbSizeMb: null,
    extensionHost: 'local',
    notes: []
  });
  assert.match(message, /Sessão do Cursor não encontrada/);
  assert.doesNotMatch(message, /eyJ/);
});

test('lists the configured database before the default Cursor path', () => {
  const paths = enumerateStateDbPaths({
    stateDbPath: 'D:\\custom\\state.vscdb',
    env: { APPDATA: 'C:\\Users\\me\\AppData\\Roaming', LOCALAPPDATA: '' },
    platform: 'win32',
    homedir: 'C:\\Users\\me',
    existsSync: () => false,
    readFileSync: () => '{}'
  });
  assert.equal(paths[0], path.normalize('D:\\custom\\state.vscdb'));
  assert.ok(paths.includes(path.normalize('C:\\Users\\me\\AppData\\Roaming\\Cursor\\User\\globalStorage\\state.vscdb')));
});

test('reads Cursor auth keys from ItemTable', { skip: !loadDatabaseSync() }, () => {
  const DatabaseSync = loadDatabaseSync();
  const directory = mkdtempSync(path.join(os.tmpdir(), 'ai-usage-cursor-'));
  const dbPath = path.join(directory, 'state.vscdb');
  const token = jwt({ exp: 9999999999 });
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('CREATE TABLE ItemTable (key TEXT, value TEXT)');
    const insert = db.prepare('INSERT INTO ItemTable (key, value) VALUES (?, ?)');
    insert.run('cursorAuth/accessToken', `"${token}"`);
    insert.run('cursorAuth/refreshToken', 'refresh-1');
    insert.run('cursorAuth/stripeMembershipType', 'pro');
  } finally {
    db.close();
  }
  try {
    const auth = readAuthDatabase(dbPath);
    assert.equal(auth.accessToken, token);
    assert.equal(auth.refreshToken, 'refresh-1');
    assert.equal(auth.membershipType, 'pro');
    assert.equal(auth.error, null);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const API_BASE_URL = 'https://api2.cursor.sh';
const OAUTH_CLIENT_ID = 'KbZUR41cY7W6zRSdpSUJ7I7mLYBKOCmB';
const ACCESS_KEY = 'cursorAuth/accessToken';
const REFRESH_KEY = 'cursorAuth/refreshToken';
const MEMBERSHIP_KEY = 'cursorAuth/stripeMembershipType';
const SECRET_KEY = 'aiUsage.cursorAccessToken';

class CursorAuthError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CursorAuthError';
    this.code = 'CURSOR_AUTH';
  }
}

function normalizeStoredToken(raw) {
  if (typeof raw === 'string') {
    let value = raw.trim().replace(/^\uFEFF/, '');
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1).trim();
    }
    return value.length > 0 ? value : null;
  }
  if (raw instanceof Uint8Array) return normalizeStoredToken(Buffer.from(raw).toString('utf8'));
  return null;
}

function decodeJwtPayload(token) {
  const parts = String(token || '').split('.');
  if (parts.length < 2) return null;
  const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
  const padded = payload + '='.repeat((4 - payload.length % 4) % 4);
  try {
    return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

function isTokenExpired(token, now = Date.now, skewSeconds = 60) {
  const payload = decodeJwtPayload(token);
  const exp = payload?.exp;
  if (typeof exp !== 'number') return false;
  const current = typeof now === 'function' ? now() : now;
  return current >= (exp - skewSeconds) * 1000;
}

function buildWorkosSessionCookie(accessToken) {
  const payload = decodeJwtPayload(accessToken);
  const sub = payload?.sub;
  if (typeof sub !== 'string' || sub.length === 0) return null;
  const parts = sub.split('|');
  const userId = parts.length > 1 ? parts[1] : parts[0];
  if (!userId) return null;
  return { userId, cookie: `${userId}%3A%3A${accessToken}` };
}

function defaultCursorStateDbPath(env = process.env, platform = process.platform, homedir = os.homedir()) {
  if (platform === 'win32') {
    if (!env.APPDATA) throw new Error('A variável APPDATA não está definida.');
    return path.join(env.APPDATA, 'Cursor', 'User', 'globalStorage', 'state.vscdb');
  }
  if (platform === 'darwin') {
    return path.join(homedir, 'Library', 'Application Support', 'Cursor', 'User', 'globalStorage', 'state.vscdb');
  }
  return path.join(homedir, '.config', 'Cursor', 'User', 'globalStorage', 'state.vscdb');
}

function readArgvUserDataDirs(env = process.env, homedir = os.homedir(), existsSync = fs.existsSync, readFileSync = fs.readFileSync) {
  const candidates = [
    path.join(homedir, '.cursor', 'argv.json'),
    path.join(env.APPDATA ?? '', 'Cursor', 'User', 'argv.json'),
    path.join(env.LOCALAPPDATA ?? '', 'Programs', 'cursor', 'resources', 'app', 'argv.json')
  ];
  const dirs = [];
  for (const argvPath of candidates) {
    if (!argvPath || !existsSync(argvPath)) continue;
    try {
      const parsed = JSON.parse(readFileSync(argvPath, 'utf8'));
      const userDataDir = parsed['user-data-dir']?.trim();
      if (userDataDir) dirs.push(userDataDir);
    } catch {
    }
  }
  return dirs;
}

function enumerateStateDbPaths({
  stateDbPath = '',
  env = process.env,
  platform = process.platform,
  homedir = os.homedir(),
  existsSync = fs.existsSync,
  readFileSync = fs.readFileSync
} = {}) {
  const seen = new Set();
  const paths = [];
  const push = (candidate) => {
    if (!candidate) return;
    const normalized = path.normalize(candidate);
    if (seen.has(normalized)) return;
    seen.add(normalized);
    paths.push(normalized);
  };
  const override = String(stateDbPath || '').trim();
  if (override) push(override);
  let defaultPath = '';
  try {
    defaultPath = defaultCursorStateDbPath(env, platform, homedir);
  } catch {
    defaultPath = '';
  }
  if (defaultPath) {
    push(defaultPath);
    push(`${defaultPath}.backup`);
  }
  for (const userDataDir of readArgvUserDataDirs(env, homedir, existsSync, readFileSync)) {
    const globalStorage = path.join(userDataDir, 'User', 'globalStorage');
    push(path.join(globalStorage, 'state.vscdb'));
    push(path.join(globalStorage, 'state.vscdb.backup'));
  }
  return paths;
}

function loadDatabaseSync() {
  try {
    return require('node:sqlite').DatabaseSync;
  } catch {
    return null;
  }
}

function readKey(db, key) {
  const row = db.prepare('SELECT value FROM ItemTable WHERE key = ? LIMIT 1').get(key);
  return normalizeStoredToken(row?.value);
}

function readAuthDatabaseSync(dbPath) {
  const DatabaseSync = loadDatabaseSync();
  if (!DatabaseSync) return null;
  const db = new DatabaseSync(dbPath, { readOnly: true, timeout: 5000 });
  try {
    return {
      accessToken: readKey(db, ACCESS_KEY),
      refreshToken: readKey(db, REFRESH_KEY),
      membershipType: readKey(db, MEMBERSHIP_KEY),
      error: null
    };
  } finally {
    db.close();
  }
}

function readKeyFromDbCli(dbPath, key) {
  const sql = `SELECT value FROM ItemTable WHERE key='${key}' LIMIT 1;`;
  const binaries = process.platform === 'win32' ? ['sqlite3.exe', 'sqlite3'] : ['sqlite3'];
  for (const binary of binaries) {
    try {
      const output = execFileSync(binary, [dbPath, sql], {
        encoding: 'utf8',
        timeout: 30000,
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true
      });
      return normalizeStoredToken(output);
    } catch {
    }
  }
  return null;
}

function readAuthDatabaseCli(dbPath) {
  return {
    accessToken: readKeyFromDbCli(dbPath, ACCESS_KEY),
    refreshToken: readKeyFromDbCli(dbPath, REFRESH_KEY),
    membershipType: readKeyFromDbCli(dbPath, MEMBERSHIP_KEY),
    error: null
  };
}

function readAuthDatabase(dbPath) {
  try {
    const sync = readAuthDatabaseSync(dbPath);
    if (sync && (sync.accessToken || sync.refreshToken || sync.membershipType || sync.error === null)) return sync;
  } catch (error) {
    const cli = readAuthDatabaseCli(dbPath);
    if (cli.accessToken || cli.refreshToken || cli.membershipType) return cli;
    return {
      accessToken: null,
      refreshToken: null,
      membershipType: null,
      error: error instanceof Error ? error.message : String(error)
    };
  }
  const cli = readAuthDatabaseCli(dbPath);
  if (cli.accessToken || cli.refreshToken || cli.membershipType) return cli;
  return {
    accessToken: null,
    refreshToken: null,
    membershipType: null,
    error: 'O leitor SQLite do Node não está disponível e o comando sqlite3 não foi encontrado.'
  };
}

function inspectCursorDatabases(paths, existsSync = fs.existsSync, statSync = fs.statSync) {
  let firstExisting = null;
  let lastError = null;
  for (const dbPath of paths) {
    if (!existsSync(dbPath)) continue;
    firstExisting = firstExisting || dbPath;
    const dbSizeMb = Math.round(statSync(dbPath).size / (1024 * 1024) * 10) / 10;
    const auth = readAuthDatabase(dbPath);
    if (auth.accessToken || auth.refreshToken || auth.membershipType) {
      return { ...auth, dbPath, dbExists: true, dbSizeMb };
    }
    if (auth.error) lastError = auth.error;
  }
  if (!firstExisting) {
    return {
      accessToken: null,
      refreshToken: null,
      membershipType: null,
      dbPath: paths[0] || '',
      dbExists: false,
      dbSizeMb: null,
      error: lastError
    };
  }
  return {
    accessToken: null,
    refreshToken: null,
    membershipType: null,
    dbPath: firstExisting,
    dbExists: true,
    dbSizeMb: Math.round(statSync(firstExisting).size / (1024 * 1024) * 10) / 10,
    error: lastError
  };
}

async function refreshAccessToken(refreshToken, fetchImpl) {
  const response = await fetchImpl(`${API_BASE_URL}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'refresh_token',
      client_id: OAUTH_CLIENT_ID,
      refresh_token: refreshToken
    })
  });
  if (!response.ok) return null;
  const json = await response.json();
  if (json.shouldLogout || !json.access_token) return null;
  return json.access_token;
}

async function resolveAccessToken({ cache, readSecret, readSqlite, fetchImpl, now = Date.now }) {
  if (cache.accessToken && !isTokenExpired(cache.accessToken, now)) return cache.accessToken;
  const secretToken = normalizeStoredToken(await readSecret());
  if (secretToken && !isTokenExpired(secretToken, now)) {
    cache.accessToken = secretToken;
    cache.source = 'secret';
    return secretToken;
  }
  const sqlite = await readSqlite();
  if (sqlite.refreshToken) cache.refreshToken = sqlite.refreshToken;
  let token = sqlite.accessToken || null;
  if (token && isTokenExpired(token, now) && cache.refreshToken) {
    const refreshed = await refreshAccessToken(cache.refreshToken, fetchImpl);
    if (refreshed) {
      cache.accessToken = refreshed;
      cache.source = 'sqlite';
      return refreshed;
    }
  }
  if (token) {
    cache.accessToken = token;
    cache.source = 'sqlite';
    return token;
  }
  if (secretToken) {
    cache.accessToken = secretToken;
    cache.source = 'secret';
    return secretToken;
  }
  return null;
}

function formatAuthFailureMessage(diagnostic) {
  const hasToken = diagnostic.sqliteAccessToken || diagnostic.secretStorageToken;
  if (diagnostic.extensionHost === 'remote' && !hasToken) {
    return 'A extensão está no host remoto e não encontrou a sessão do Cursor.';
  }
  if (!diagnostic.stateDbExists && !diagnostic.secretStorageToken) {
    return 'Sessão do Cursor não encontrada. Entre no Cursor nesta máquina.';
  }
  if (diagnostic.stateDbExists && !diagnostic.sqliteAccessToken && diagnostic.stateDbSizeMb !== null && diagnostic.stateDbSizeMb > 256) {
    return 'O banco do Cursor está grande demais para ser lido.';
  }
  if (diagnostic.notes.some((note) => /sqlite/i.test(note))) {
    return 'Não foi possível abrir o banco local do Cursor.';
  }
  return 'Nenhuma sessão do Cursor encontrada.';
}

module.exports = {
  CursorAuthError,
  SECRET_KEY,
  ACCESS_KEY,
  normalizeStoredToken,
  decodeJwtPayload,
  isTokenExpired,
  buildWorkosSessionCookie,
  enumerateStateDbPaths,
  readAuthDatabase,
  inspectCursorDatabases,
  resolveAccessToken,
  formatAuthFailureMessage,
  loadDatabaseSync
};

const fs = require('node:fs');
const {
  CursorAuthError,
  SECRET_KEY,
  normalizeStoredToken,
  buildWorkosSessionCookie,
  enumerateStateDbPaths,
  inspectCursorDatabases,
  resolveAccessToken,
  formatAuthFailureMessage
} = require('./cursorAuth');
const { fetchUsageSnapshot, cursorUsageView } = require('./cursorUsage');

class CursorSource {
  constructor(vscode, secrets, options = {}) {
    this.id = 'cursor';
    this.label = 'Cursor';
    this.vscode = vscode;
    this.secrets = secrets;
    this.fetch = options.fetch || globalThis.fetch;
    this.now = options.now || Date.now;
    this.dbPaths = options.dbPaths;
    this.cache = {};
  }

  isActiveChat() {
    return /cursor/i.test(String(this.vscode.env.appName || ''));
  }

  databasePaths() {
    if (Array.isArray(this.dbPaths)) return this.dbPaths;
    return enumerateStateDbPaths();
  }

  async isAvailable() {
    if (this.isActiveChat()) return true;
    if (normalizeStoredToken(await this.secrets.get(SECRET_KEY))) return true;
    if (Array.isArray(this.dbPaths)) return this.dbPaths.some((candidate) => fs.existsSync(candidate));
    return false;
  }

  invalidate() {
    this.cache = {};
  }

  async readSqlite() {
    const inspected = inspectCursorDatabases(this.databasePaths());
    return {
      accessToken: inspected.accessToken,
      refreshToken: inspected.refreshToken,
      membershipType: inspected.membershipType
    };
  }

  async getAccessToken() {
    return resolveAccessToken({
      cache: this.cache,
      readSecret: () => this.secrets.get(SECRET_KEY),
      readSqlite: () => this.readSqlite(),
      fetchImpl: this.fetch,
      now: this.now
    });
  }

  async authFailureMessage() {
    const inspected = inspectCursorDatabases(this.databasePaths());
    const secretToken = normalizeStoredToken(await this.secrets.get(SECRET_KEY));
    const notes = [];
    if (inspected.error) notes.push(`sqlite: ${inspected.error}`);
    if (this.vscode.env.remoteName) notes.push(`remoto: ${this.vscode.env.remoteName}`);
    return formatAuthFailureMessage({
      stateDbExists: inspected.dbExists,
      stateDbSizeMb: inspected.dbSizeMb,
      extensionHost: this.vscode.env.remoteName ? 'remote' : 'local',
      sqliteAccessToken: Boolean(inspected.accessToken),
      secretStorageToken: Boolean(secretToken),
      notes
    });
  }

  async readUsage() {
    const token = await this.getAccessToken();
    if (!token) throw new CursorAuthError(await this.authFailureMessage());
    return cursorUsageView(await fetchUsageSnapshot(token, this.fetch, buildWorkosSessionCookie));
  }

  dispose() {
    this.invalidate();
  }
}

module.exports = { CursorSource };

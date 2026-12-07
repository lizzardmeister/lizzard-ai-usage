const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const KEYCHAIN_SERVICE = 'Claude Code-credentials';

class ClaudeAuthError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ClaudeAuthError';
    this.code = 'CLAUDE_AUTH';
  }
}

function claudeConfigDir(env = process.env, homedir = os.homedir()) {
  const override = String(env.CLAUDE_CONFIG_DIR || '').trim();
  return override || path.join(homedir, '.claude');
}

function claudeCredentialsPath(env = process.env, homedir = os.homedir()) {
  return path.join(claudeConfigDir(env, homedir), '.credentials.json');
}

function parseClaudeCredentials(raw) {
  let oauth;
  try {
    oauth = JSON.parse(String(raw).trim().replace(/^﻿/, '')).claudeAiOauth;
  } catch {
    return null;
  }
  const accessToken = typeof oauth?.accessToken === 'string' ? oauth.accessToken.trim() : '';
  if (!accessToken) return null;
  return {
    accessToken,
    expiresAt: Number.isFinite(oauth.expiresAt) ? oauth.expiresAt : null,
    subscriptionType: typeof oauth.subscriptionType === 'string' ? oauth.subscriptionType.trim() : null
  };
}

function readKeychainCredentials(platform = process.platform) {
  if (platform !== 'darwin') return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile('security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-w'], {
      encoding: 'utf8',
      timeout: 10000,
      windowsHide: true
    }, (error, stdout) => resolve(error ? null : parseClaudeCredentials(stdout)));
  });
}

async function readClaudeCredentials({
  env = process.env,
  homedir = os.homedir(),
  platform = process.platform,
  readFile = fs.promises.readFile,
  readKeychain = readKeychainCredentials
} = {}) {
  try {
    const parsed = parseClaudeCredentials(await readFile(claudeCredentialsPath(env, homedir), 'utf8'));
    if (parsed) return parsed;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return readKeychain(platform);
}

function isCredentialExpired(credentials, now = Date.now, skewMs = 60000) {
  if (!Number.isFinite(credentials?.expiresAt)) return false;
  const current = typeof now === 'function' ? now() : now;
  return current >= credentials.expiresAt - skewMs;
}

module.exports = {
  ClaudeAuthError,
  claudeCredentialsPath,
  parseClaudeCredentials,
  readClaudeCredentials,
  isCredentialExpired
};

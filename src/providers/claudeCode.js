const fs = require('node:fs');
const {
  ClaudeAuthError,
  claudeCredentialsPath,
  readClaudeCredentials,
  isCredentialExpired
} = require('./claudeAuth');
const { claudeUsageView, fetchClaudeUsage } = require('./claudeUsage');

class ClaudeCodeSource {
  constructor(vscode, options = {}) {
    this.id = 'claude-code';
    this.label = 'Claude Code';
    this.vscode = vscode;
    this.fetch = options.fetch || globalThis.fetch;
    this.now = options.now || Date.now;
    this.readCredentials = options.readCredentials || readClaudeCredentials;
    this.credentialsPath = options.credentialsPath || claudeCredentialsPath();
    this.existsSync = options.existsSync || fs.existsSync;
  }

  isAvailable() {
    return Boolean(this.vscode.extensions.getExtension('anthropic.claude-code') || this.existsSync(this.credentialsPath));
  }

  async readUsage() {
    const credentials = await this.readCredentials();
    if (!credentials) {
      throw new ClaudeAuthError('Sessão do Claude Code não encontrada. Entre com /login no Claude Code nesta máquina.');
    }
    if (isCredentialExpired(credentials, this.now)) {
      throw new ClaudeAuthError('A sessão do Claude Code expirou. Abra o Claude Code para renová-la.');
    }
    const raw = await fetchClaudeUsage(credentials.accessToken, this.fetch);
    return claudeUsageView(raw, { subscriptionType: credentials.subscriptionType, now: this.now() });
  }

  dispose() {}
}

module.exports = { ClaudeCodeSource };

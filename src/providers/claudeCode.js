const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { remainingDurationLabel } = require('../usage');
const { labeledQuotas } = require('../usageView');

function claudeWindows(snapshot, now) {
  const limits = snapshot?.rate_limits;
  return [
    { name: '5h', value: limits?.five_hour },
    { name: '1sem', value: limits?.seven_day }
  ].filter(({ value }) => Number.isFinite(value?.used_percentage) &&
    Number.isFinite(value?.resets_at) && value.resets_at * 1000 > now);
}

function formatClaudeUsage(snapshot, now = Date.now(), locale) {
  const windows = claudeWindows(snapshot, now);
  if (!windows.length) {
    return {
      headline: 'sem dados',
      levelPercent: 0,
      blocks: [
        { kind: 'title', text: 'Claude Code' },
        { kind: 'text', text: 'Abra uma sessão Claude Code e aguarde a primeira resposta.' }
      ]
    };
  }

  const quotas = windows.map(({ name, value }) => ({
    name,
    percent: value.used_percentage,
    resetsAt: value.resets_at
  }));
  const lines = quotas.map((quota) => {
    const when = new Date(quota.resetsAt * 1000).toLocaleString(locale);
    return `${quota.name}: resta ${remainingDurationLabel(quota, now)}; renova em ${when}`;
  });
  if (Number.isFinite(snapshot.capturedAt)) {
    lines.push(`Última informação recebida do Claude Code: ${new Date(snapshot.capturedAt).toLocaleString(locale)}.`);
  }
  return labeledQuotas({ title: 'Claude Code', quotas, footer: lines.join('\n') });
}

class ClaudeCodeSource {
  constructor(vscode, storageUri, options = {}) {
    this.id = 'claude-code';
    this.label = 'Claude Code';
    this.vscode = vscode;
    this.storageUri = storageUri;
    this.readFile = options.readFile || fs.promises.readFile;
    this.existsSync = options.existsSync || fs.existsSync;
    this.now = options.now || Date.now;
  }

  get snapshotPath() {
    return path.join(this.storageUri.fsPath, 'claude-rate-limits.json');
  }

  isAvailable() {
    return Boolean(this.vscode.extensions.getExtension('anthropic.claude-code') || this.existsSync(this.snapshotPath));
  }

  async ensureCapture() {
    const capturePath = path.join(this.storageUri.fsPath, 'claude-statusline-capture.js');
    const settingsPath = path.join(os.homedir(), '.claude', 'settings.json');
    const quote = (value) => process.platform === 'win32'
      ? `"${value}"`
      : `'${value.replaceAll("'", "'\\''")}'`;
    const command = `node ${quote(capturePath)} ${quote(this.snapshotPath)}`;
    let settings = {};
    try {
      settings = JSON.parse(await this.readFile(settingsPath, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (settings.statusLine?.command === command && this.existsSync(capturePath)) return;
    if (settings.statusLine && settings.statusLine.command !== command) {
      throw new Error('O Claude Code já tem uma statusLine diferente.');
    }
    await fs.promises.mkdir(this.storageUri.fsPath, { recursive: true });
    if (!this.existsSync(capturePath)) {
      await fs.promises.copyFile(path.join(__dirname, 'claudeStatuslineCapture.js'), capturePath);
    }
    settings.statusLine = { ...settings.statusLine, type: 'command', command };
    await fs.promises.mkdir(path.dirname(settingsPath), { recursive: true });
    await fs.promises.writeFile(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
  }

  async readUsage() {
    if (this.vscode.extensions.getExtension('anthropic.claude-code')) await this.ensureCapture();
    let snapshot;
    try {
      snapshot = JSON.parse(await this.readFile(this.snapshotPath, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return formatClaudeUsage(null, this.now());
      throw error;
    }
    return formatClaudeUsage(snapshot, this.now());
  }

  dispose() {}
}

module.exports = { ClaudeCodeSource, formatClaudeUsage };

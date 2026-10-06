const fs = require('node:fs');
const path = require('node:path');
const { AppServerClient } = require('../appServerClient');
const { codexUsageView } = require('../usage');

class CodexSource {
  constructor(vscode, onChanged) {
    this.id = 'codex';
    this.label = 'Codex';
    this.vscode = vscode;
    this.onChanged = onChanged;
    this.client = null;
  }

  isAvailable() {
    return Boolean(this.vscode.extensions.getExtension('openai.chatgpt'));
  }

  executable() {
    const extension = this.vscode.extensions.getExtension('openai.chatgpt');
    const platform = { win32: 'windows', linux: 'linux', darwin: 'macos' }[process.platform];
    const arch = { x64: 'x86_64', arm64: 'aarch64' }[process.arch];
    if (extension && platform && arch) {
      const filename = process.platform === 'win32' ? 'codex.exe' : 'codex';
      const candidate = path.join(extension.extensionPath, 'bin', `${platform}-${arch}`, filename);
      if (fs.existsSync(candidate)) return candidate;
    }
    return 'codex';
  }

  async readUsage() {
    if (!this.client) {
      const client = new AppServerClient(this.executable());
      this.client = client;
      client.on('updated', this.onChanged);
      client.on('disconnected', () => {
        if (this.client === client) this.client = null;
      });
    }
    return codexUsageView(await this.client.readRateLimits());
  }

  reset() {
    this.client?.dispose();
    this.client = null;
  }

  dispose() {
    this.reset();
  }
}

module.exports = { CodexSource };

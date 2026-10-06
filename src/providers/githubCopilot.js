const GITHUB_API_VERSION = '2026-03-10';

function number(value) {
  return Number.isFinite(value) ? value : 0;
}

function formatNumber(value) {
  return String(Math.round(value * 100) / 100);
}

function nextMonthLabel(now) {
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return reset.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
}

function formatCopilotUsage(creditReport, monthlyCredits, now = new Date()) {
  const credits = (creditReport.usageItems || []).reduce((total, item) => total + number(item.grossQuantity), 0);
  const allowance = Number.isFinite(monthlyCredits) && monthlyCredits > 0 ? monthlyCredits : null;
  const percent = allowance ? credits / allowance * 100 : null;
  const used = formatNumber(credits);
  const total = allowance ? formatNumber(allowance) : null;
  const blocks = [{ kind: 'title', text: 'GitHub Copilot' }];
  if (percent !== null) blocks.push({ kind: 'bar', label: `${used} / ${total}`, percent });
  else blocks.push({ kind: 'text', text: `${used} créditos` });
  blocks.push({ kind: 'text', text: `Próximo ciclo: ${nextMonthLabel(now)}` });
  return {
    headline: total ? `${used}/${total}` : `${used} cr`,
    levelPercent: percent ?? 0,
    blocks
  };
}

class GitHubCopilotSource {
  constructor(vscode, secrets, options = {}) {
    this.id = 'github-copilot';
    this.label = 'GitHub Copilot';
    this.vscode = vscode;
    this.secrets = secrets;
    this.fetch = options.fetch || globalThis.fetch;
    this.now = options.now || (() => new Date());
    this.secretKey = 'aiUsage.githubCopilotToken';
  }

  async accessToken() {
    const stored = await this.secrets.get(this.secretKey);
    if (stored && String(stored).trim()) return String(stored).trim();
    if (!this.vscode.authentication?.getSession) return null;
    try {
      const session = await this.vscode.authentication.getSession('github', ['read:user'], { silent: true });
      return session?.accessToken || null;
    } catch {
      return null;
    }
  }

  async isAvailable() {
    return Boolean(this.vscode.extensions.getExtension('github.copilot-chat') && await this.accessToken());
  }

  async request(url, token) {
    const response = await this.fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': GITHUB_API_VERSION
      }
    });
    if (!response.ok) throw new Error(`GitHub respondeu ${response.status}`);
    return response.json();
  }

  async readUsage() {
    const token = await this.accessToken();
    if (!token) throw new Error('Nenhuma sessão do GitHub encontrada para ler o Copilot.');

    const now = this.now();
    const account = await this.request('https://api.github.com/user', token);
    const base = `https://api.github.com/users/${encodeURIComponent(account.login)}/settings/billing`;
    const query = new URLSearchParams({
      year: String(now.getUTCFullYear()),
      month: String(now.getUTCMonth() + 1)
    });
    const creditReport = await this.request(`${base}/ai_credit/usage?${query}`, token);
    const monthlyCredits = this.vscode.workspace.getConfiguration('aiUsage').get('copilotMonthlyCredits', 0);
    return formatCopilotUsage(creditReport, monthlyCredits, now);
  }

  dispose() {}
}

module.exports = { GitHubCopilotSource, formatCopilotUsage };

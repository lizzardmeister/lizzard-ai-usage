const { resolveSource } = require('./sourceResolver');
const { formatUpdatedTime, meterLevel, renderMeterMarkdown, themeBackground } = require('./usageView');

const REFRESH_MS = 10 * 60 * 1000;

class UsageMonitor {
  constructor(vscode, context, sources) {
    this.vscode = vscode;
    this.context = context;
    this.sources = sources;
    this.refreshId = 0;
    this.timer = null;
    this.usageItem = null;
    this.switchItem = null;
  }

  start() {
    this.usageItem = this.vscode.window.createStatusBarItem('aiUsage.usage', this.vscode.StatusBarAlignment.Right, -1001);
    this.usageItem.name = 'AI Usage';
    this.usageItem.text = '$(pulse) …';
    this.usageItem.tooltip = 'Lendo uso…';
    this.usageItem.command = 'aiUsage.refresh';
    this.usageItem.show();

    this.switchItem = this.vscode.window.createStatusBarItem('aiUsage.switch', this.vscode.StatusBarAlignment.Right, -1002);
    this.switchItem.name = 'AI Usage: trocar LLM';
    this.switchItem.text = '$(gear)';
    this.switchItem.tooltip = 'Trocar LLM';
    this.switchItem.command = 'aiUsage.selectSource';
    this.switchItem.show();

    this.context.subscriptions.push(this.usageItem, this.switchItem);
    this.context.subscriptions.push(this.vscode.commands.registerCommand('aiUsage.refresh', () => this.refresh({ invalidate: true })));
    this.context.subscriptions.push(this.vscode.commands.registerCommand('aiUsage.selectSource', () => this.selectSource()));
    this.context.subscriptions.push(this.vscode.extensions.onDidChange(() => this.refresh()));
    this.context.subscriptions.push(this.vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('aiUsage.copilotMonthlyCredits')) void this.refresh();
    }));
    this.schedule();
    void this.refresh();
  }

  schedule() {
    clearInterval(this.timer);
    this.timer = setInterval(() => void this.refresh(), REFRESH_MS);
  }

  showEmpty() {
    this.usageItem.text = '$(pulse) selecione fonte';
    this.usageItem.tooltip = 'Use a engrenagem para escolher a LLM.';
    this.usageItem.command = 'aiUsage.selectSource';
    this.usageItem.backgroundColor = undefined;
  }

  showLoading() {
    this.usageItem.text = '$(sync~spin)';
    this.usageItem.tooltip = 'Lendo uso…';
    this.usageItem.command = 'aiUsage.refresh';
    this.usageItem.backgroundColor = undefined;
  }

  showView(view) {
    const tooltip = new this.vscode.MarkdownString(renderMeterMarkdown(view, new Date()), true);
    tooltip.supportHtml = true;
    tooltip.isTrusted = true;
    this.usageItem.text = `$(pulse) ${view.headline}`;
    this.usageItem.tooltip = tooltip;
    this.usageItem.command = 'aiUsage.refresh';
    this.usageItem.backgroundColor = themeBackground(this.vscode, meterLevel(view.levelPercent));
  }

  showError(message) {
    const tooltip = new this.vscode.MarkdownString(message, true);
    tooltip.isTrusted = true;
    tooltip.appendMarkdown(`\n\n*${formatUpdatedTime(new Date())} · clique para atualizar*`);
    this.usageItem.text = '$(pulse) !';
    this.usageItem.tooltip = tooltip;
    this.usageItem.command = 'aiUsage.refresh';
    this.usageItem.backgroundColor = new this.vscode.ThemeColor('statusBarItem.errorBackground');
  }

  async refresh(options = {}) {
    const currentId = ++this.refreshId;
    if (options.invalidate) this.sources.forEach((source) => source.invalidate?.());
    const preference = this.context.globalState.get('preferredSource', 'auto');
    const source = await resolveSource(this.sources, preference);
    if (currentId !== this.refreshId) return;
    if (!source) {
      this.showEmpty();
      return;
    }
    this.showLoading();
    try {
      const view = await source.readUsage();
      if (currentId !== this.refreshId) return;
      this.showView(view);
    } catch (error) {
      if (currentId !== this.refreshId) return;
      this.showError(error?.message || 'Não foi possível ler o uso.');
    }
  }

  async selectSource() {
    const availability = await Promise.all(this.sources.map(async (source) => Boolean(await source.isAvailable())));
    const choices = [
      { label: 'Automático', description: 'Usar a LLM detectada', id: 'auto' },
      ...this.sources.filter((_, index) => availability[index]).map((source) => ({ label: source.label, id: source.id }))
    ];
    const selected = await this.vscode.window.showQuickPick(choices, { placeHolder: 'Trocar LLM' });
    if (!selected) return;
    await this.context.globalState.update('preferredSource', selected.id);
    void this.refresh();
  }

  dispose() {
    clearInterval(this.timer);
    this.timer = null;
    this.sources.forEach((source) => source.dispose?.());
  }
}

module.exports = { UsageMonitor, REFRESH_MS };

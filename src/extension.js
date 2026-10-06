const vscode = require('vscode');
const { UsageMonitor } = require('./usageMonitor');
const { CursorSource } = require('./providers/cursor');
const { CodexSource } = require('./providers/codex');
const { GitHubCopilotSource } = require('./providers/githubCopilot');
const { ClaudeCodeSource } = require('./providers/claudeCode');

let monitor;

function activate(context) {
  const sources = [
    new CursorSource(vscode, context.secrets),
    new CodexSource(vscode, () => monitor?.refresh()),
    new GitHubCopilotSource(vscode, context.secrets),
    new ClaudeCodeSource(vscode, context.globalStorageUri)
  ];
  monitor = new UsageMonitor(vscode, context, sources);
  monitor.start();
}

function deactivate() {
  monitor?.dispose();
  monitor = null;
}

module.exports = { activate, deactivate };

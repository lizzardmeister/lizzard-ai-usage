const TOOLTIP_BACKGROUND = '#1e1e1e';
const BAR_FILL_COLOR = '#3b82f6';
const ROW_STYLE = 'margin-bottom:5px;';
const LABEL_STYLE = 'line-height:1.25;';
const BAR_ROW_STYLE = 'line-height:1;margin-top:1px;';
const PRE_STYLE = 'margin:0;padding:0;line-height:1;border:0;background:transparent;';
const BAR_STYLE = {
  segments: 34,
  fillGlyph: '▓',
  fillColor: BAR_FILL_COLOR,
  useSubscript: true
};

function parseHexColor(hex) {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(String(hex).trim().toLowerCase());
  if (!match) throw new Error(`Invalid hex color: ${hex}`);
  const raw = match[1];
  const expanded = raw.length === 3 ? raw.split('').map((ch) => ch + ch).join('') : raw;
  return {
    r: Number.parseInt(expanded.slice(0, 2), 16),
    g: Number.parseInt(expanded.slice(2, 4), 16),
    b: Number.parseInt(expanded.slice(4, 6), 16)
  };
}

function rgbToHex({ r, g, b }) {
  const channel = (value) => value.toString(16).padStart(2, '0');
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

function deriveTrackColor(fillColor, background = TOOLTIP_BACKGROUND) {
  const fill = parseHexColor(fillColor);
  const bg = parseHexColor(background);
  const blend = (a, b) => Math.floor((a + b) / 2);
  return rgbToHex({
    r: blend(fill.r, bg.r),
    g: blend(fill.g, bg.g),
    b: blend(fill.b, bg.b)
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
}

function formatPercent(value) {
  if (!Number.isFinite(value)) return '0%';
  return `${Math.round(value)}%`;
}

function formatUpdatedTime(date, locale) {
  return date.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
}

function renderSmallBar(percent) {
  const clamped = Math.min(100, Math.max(0, percent));
  const fillCount = Math.round(clamped / 100 * BAR_STYLE.segments);
  const trackCount = BAR_STYLE.segments - fillCount;
  const glyph = escapeHtml(BAR_STYLE.fillGlyph);
  const fillColor = escapeHtml(BAR_STYLE.fillColor);
  const trackColor = escapeHtml(deriveTrackColor(BAR_STYLE.fillColor));
  const colored = `<pre style="${PRE_STYLE}"><span style="color:${fillColor};">${glyph.repeat(fillCount)}</span><span style="color:${trackColor};">${glyph.repeat(trackCount)}</span></pre>`;
  return `<div style="${BAR_ROW_STYLE}"><sub style="line-height:1;">${colored}</sub></div>`;
}

function renderMetricRow(label, percent) {
  return `<div style="${ROW_STYLE}"><div style="${LABEL_STYLE}">${escapeHtml(label)}</div>${renderSmallBar(percent)}</div>`;
}

function meterLevel(percent) {
  if (percent >= 95) return 'error';
  if (percent >= 80) return 'warning';
  return null;
}

function labeledQuotas({ title, quotas, footer }) {
  const rows = quotas.map((quota) => ({
    percent: quota.percent,
    label: `${quota.name} ${formatPercent(quota.percent)}`
  }));
  const blocks = [
    { kind: 'title', text: title },
    ...rows.map((row) => ({ kind: 'bar', label: row.label, percent: row.percent }))
  ];
  if (footer) blocks.push({ kind: 'text', text: footer });
  return {
    headline: rows.map((row) => row.label).join(' · '),
    levelPercent: rows.length ? Math.max(...rows.map((row) => row.percent)) : 0,
    blocks
  };
}

function renderMeterMarkdown(view, updatedAt, locale) {
  const lines = [];
  for (const block of view.blocks) {
    if (block.kind === 'title') {
      lines.push(`**${escapeHtml(block.text)}**`);
      lines.push('');
    } else if (block.kind === 'bar') {
      lines.push(renderMetricRow(block.label, block.percent));
      lines.push('');
    } else if (block.kind === 'text') {
      lines.push(String(block.text).split('\n').map(escapeHtml).join('<br>'));
      lines.push('');
    }
  }
  let markdown = lines.join('\n').replace(/\n+$/, '');
  if (updatedAt) {
    markdown += `\n\n---\n*Updated ${formatUpdatedTime(updatedAt, locale)} · click to refresh*`;
  }
  return markdown;
}

function themeBackground(vscode, level) {
  if (level === 'error') return new vscode.ThemeColor('statusBarItem.errorBackground');
  if (level === 'warning') return new vscode.ThemeColor('statusBarItem.warningBackground');
  return undefined;
}

module.exports = {
  BAR_FILL_COLOR,
  deriveTrackColor,
  formatPercent,
  formatUpdatedTime,
  meterLevel,
  labeledQuotas,
  renderMeterMarkdown,
  themeBackground
};

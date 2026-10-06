const { labeledQuotas } = require('./usageView');

function usedPercent(window) {
  if (!window || !Number.isFinite(window.usedPercent)) return null;
  return Math.max(0, Math.min(100, window.usedPercent));
}

function durationLabel(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) return 'limite';
  if (minutes % 10080 === 0) return `${minutes / 10080}sem`;
  if (minutes % 1440 === 0) return `${minutes / 1440}d`;
  if (minutes % 60 === 0) return `${minutes / 60}h`;
  return `${minutes}min`;
}

function remainingDurationLabel(window, now) {
  if (!Number.isFinite(window?.resetsAt)) return durationLabel(window?.windowDurationMins);

  const remainingMinutes = Math.max(0, Math.floor((window.resetsAt * 1000 - now) / 60000));
  if (remainingMinutes === 0) return 'agora';

  const days = Math.floor(remainingMinutes / 1440);
  const hours = Math.floor((remainingMinutes % 1440) / 60);
  const minutes = remainingMinutes % 60;
  if (days) return hours ? `${days}d${hours}h` : `${days}d`;
  if (hours) return minutes ? `${hours}h${minutes}min` : `${hours}h`;
  return `${minutes}min`;
}

function windowsFor(result) {
  const bucket = result?.rateLimitsByLimitId?.codex || result?.rateLimits;
  if (!bucket) return [];
  return [bucket.primary, bucket.secondary].filter((window) => usedPercent(window) !== null);
}

function codexUsageView(result, locale, now = Date.now()) {
  const windows = windowsFor(result);
  if (!windows.length) {
    return {
      headline: 'sem dados',
      levelPercent: 0,
      blocks: [
        { kind: 'title', text: 'Codex' },
        { kind: 'text', text: 'O Codex não retornou limites de uso.' }
      ]
    };
  }

  const quotas = windows.map((window) => ({
    name: durationLabel(window.windowDurationMins),
    percent: usedPercent(window),
    resetsAt: window.resetsAt,
    windowDurationMins: window.windowDurationMins
  }));
  const footer = quotas.map((quota) => {
    const remain = remainingDurationLabel(quota, now);
    const when = Number.isFinite(quota.resetsAt)
      ? new Date(quota.resetsAt * 1000).toLocaleString(locale)
      : 'desconhecido';
    return `${quota.name}: resta ${remain}; renova em ${when}`;
  }).join('\n');
  return labeledQuotas({ title: 'Codex', quotas, footer });
}

module.exports = { codexUsageView, usedPercent, durationLabel, remainingDurationLabel };

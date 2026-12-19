import { latencyText, type Severity, type SignalReport } from '@oss-signal/core';

const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const MAGENTA = '\x1b[35m';
const CYAN = '\x1b[36m';

function severityColor(severity: Severity): string {
  switch (severity) {
    case 'critical':
      return RED;
    case 'high':
      return MAGENTA;
    case 'moderate':
      return YELLOW;
    case 'low':
      return GREEN;
  }
}

function pad(text: string, width: number): string {
  return text.length >= width ? text : text + ' '.repeat(width - text.length);
}

function padStart(text: string, width: number): string {
  return text.length >= width ? text : ' '.repeat(width - text.length) + text;
}

function bandLabel(band: string): string {
  return (
    { healthy: 'healthy', watch: 'watch', stressed: 'stressed', critical: 'critical' }[band] ?? band
  );
}

export function formatReport(report: SignalReport, useColor = true): string {
  const c = (code: string, text: string) => (useColor ? `${code}${text}${RESET}` : text);

  const lines: string[] = [];
  lines.push(c(BOLD, `OSS Maintainer Signal`));
  lines.push(
    `${c(CYAN, `${report.repo.owner}/${report.repo.name}`)} — analyzed over ${report.windowDays} days`,
  );
  lines.push('');

  const { score, band, breakdown } = report.composite;
  const bandColor =
    band === 'critical' ? RED : band === 'stressed' ? MAGENTA : band === 'watch' ? YELLOW : GREEN;
  lines.push(
    report.partial
      ? 'Capacity risk withheld (needs review)'
      : breakdown.length
        ? `Capacity risk: ${score} / 100 ${c(bandColor, bandLabel(band))}`
        : 'Capacity risk unavailable',
  );
  for (const note of report.notes ?? []) lines.push(note);
  lines.push('');

  const header =
    pad('Signal', 26) + pad('Value', 22) + padStart('Score', 7) + '  ' + pad('Severity', 10);
  lines.push(c(DIM, header));
  lines.push(c(DIM, '-'.repeat(header.length)));

  for (const s of report.signals) {
    const value =
      s.available === false
        ? '—'
        : s.id === 'resolution-latency'
          ? latencyText(s.value)
          : `${s.value} ${s.unit}`;
    const score = s.available === false ? '—' : String(s.score);
    lines.push(
      pad(s.label, 26) +
        pad(value, 22) +
        padStart(score, 7) +
        '  ' +
        pad(s.available === false ? 'N/A' : c(severityColor(s.severity), s.severity), 10),
    );
  }

  lines.push('');
  for (const s of report.signals)
    if (s.available === false) lines.push(s.label + ' excluded. ' + s.details.note);
  if (report.composite.soloAdjustment)
    lines.push('Healthy solo queue. Bus factor and concentration weights halved before normalization.');
  lines.push(c(DIM, report.partial ? 'Available evidence only' : 'Weighted contributions'));
  for (const b of breakdown) {
    const label = report.signals.find((s) => s.id === b.id)?.label ?? b.id;
    const bar = barGraph(b.weighted, 100, 20, useColor);
    lines.push(`${pad(label, 26)} ${padStart(String(b.weight), 4)}% ${bar}`);
  }

  lines.push('');
  lines.push(c(DIM, 'Scores are 0 (healthy) .. 100 (severe risk). See docs/signals.md for method.'));
  return lines.join('\n');
}

function barGraph(value: number, max: number, width: number, useColor: boolean): string {
  const filled = Math.round((Math.max(0, Math.min(max, value)) / max) * width);
  return (
    (useColor ? CYAN : '') + '#'.repeat(filled) + (useColor ? RESET : '') + '-'.repeat(width - filled)
  );
}

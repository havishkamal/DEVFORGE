import { redact } from './redact.js';

/** Makes untrusted text safe inside a Markdown report (no HTML, links, mentions or table breaks). */
export function md(value) {
  return redact(value).replace(/\s*\n\s*/g, ' ')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/([\\`*_[\]|~])/g, '\\$1')
    .replace(/@(?=\w)/g, '@​').replace(/:\/\//g, ':​//');
}

export const LEVELS = ['error', 'warning', 'info'];
const ICON = { error: '❌', warning: '⚠️', info: 'ℹ️' };
export const countLevels = (findings) => Object.fromEntries(LEVELS.map((l) => [l, findings.filter((f) => f.level === l).length]));

export function renderTool(result, { maxFindings = 100, maxRows = 100 } = {}) {
  const lines = [`## ${result.title}`, ''];
  if (result.status !== 'ok') lines.push(`**Status: ${result.status}**`, '');
  lines.push(md(result.summary), '');
  const sorted = [...result.findings].sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
  for (const f of sorted.slice(0, maxFindings)) {
    const where = f.file ? ` — ${md(f.file)}${f.line ? `:${f.line}` : ''}` : '';
    lines.push(`- ${ICON[f.level]} **${md(f.rule)}**${where}: ${md(f.message)}`);
    if (f.why) lines.push(`  - Why it matters: ${md(f.why)}`);
    if (f.suggestion) lines.push(`  - Suggestion: ${md(f.suggestion)}`);
  }
  if (sorted.length > maxFindings) lines.push(`- …and ${sorted.length - maxFindings} more (see the JSON report).`);
  if (!sorted.length && result.status === 'ok') lines.push('No findings.');
  for (const section of result.sections ?? []) {
    lines.push('', `### ${md(section.heading)}`, '');
    if (!section.rows.length) { lines.push('None.'); continue; }
    lines.push(`| ${section.columns.map(md).join(' | ')} |`, `|${section.columns.map(() => '---').join('|')}|`);
    for (const row of section.rows.slice(0, maxRows)) lines.push(`| ${row.map((c) => md(c)).join(' | ')} |`);
    if (section.rows.length > maxRows) lines.push('', `…${section.rows.length - maxRows} more rows in the JSON report.`);
  }
  if (result.notes?.length) lines.push('', '**Limits of this check**', '', ...result.notes.map((n) => `- ${md(n)}`));
  return lines.join('\n') + '\n';
}

export function renderCombined(results) {
  const rows = results.map((r) => { const c = countLevels(r.findings); return `| ${r.title} | ${r.status} | ${c.error} | ${c.warning} | ${c.info} |`; });
  return ['# DevForge report', '', '| Tool | Status | Errors | Warnings | Info |', '|---|---|---|---|---|', ...rows, '',
    ...results.map((r) => renderTool(r))].join('\n');
}

/** Deep-redacts every string before JSON is written to disk. */
export const toSafeJson = (value) => JSON.stringify(value, (k, v) => (typeof v === 'string' ? redact(v) : v), 2) + '\n';

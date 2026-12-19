import { createHash } from 'node:crypto';
import { redact } from '../../shared/redact.js';

const clean = (line) => line
  .replace(/^\uFEFF/, '')
  .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
  .replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z\s?/, '')
  .trim();

const ERROR_LINE = /##\[error\]|\b(error|errors|failed|failure|fatal|exception|panic(?:ked)?|traceback|assert\w*|denied|not found|cannot|unable)\b|\w(Error|Exception)\b|✖|✗|^not ok\b|\bERR!/i;
// Lines that appear in almost every failure and so identify nothing.
const GENERIC = /^(##\[error\])?\s*(process completed with exit code \d+\.?|npm (err!|error) (a complete log|code |errno|path|command|\s*$)|.*\b0 (errors|failed)\b)/i;

/** Picks the lines that best describe why a job failed. */
export function errorLines(log, max = 8) {
  const seen = new Set();
  const hits = [];
  for (const raw of String(log).split('\n')) {
    const line = clean(raw).slice(0, 400);
    if (!line || !ERROR_LINE.test(line) || GENERIC.test(line) || seen.has(line)) continue;
    seen.add(line);
    hits.push(redact(line.replace(/^##\[error\]/, '')));
  }
  return hits.slice(0, max);
}

/** Removes details that change from run to run. */
export function normalize(line) {
  return line.toLowerCase()
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>')
    .replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{7,64}\b/g, '<hash>')
    .replace(/\d{4}-\d\d-\d\d[t ]?[\d:.z+-]*/g, '<date>')
    .replace(/(\/home\/runner\/work\/[^/\s]+\/[^/\s]+|\/__w\/[^/\s]+\/[^/\s]+|[a-z]:\\a\\[^\\\s]+\\[^\\\s]+)/g, '<workspace>')
    .replace(/\/tmp\/\S+/g, '<tmp>')
    .replace(/\d+(\.\d+)?/g, '<n>')
    .replace(/\s+/g, ' ').trim();
}

export function signatureOf(lines) {
  const signature = [...new Set(lines.map(normalize))].slice(0, 8);
  if (!signature.length) return null;
  const fingerprint = createHash('sha256').update([...signature].sort().join('\n')).digest('hex').slice(0, 16);
  return { fingerprint, signature };
}

/** Jaccard similarity of the words in two signatures (0 = different, 1 = same). */
export function similarity(a, b) {
  const words = (s) => new Set(s.join(' ').match(/[a-z_]{2,}/g) ?? []);
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  const both = [...x].filter((w) => y.has(w)).length;
  return both / (x.size + y.size - both);
}

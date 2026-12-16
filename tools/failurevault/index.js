import { readText, exists } from '../../shared/files.js';
import { numberOption } from '../../shared/config.js';
import { parseYaml } from '../../shared/yaml.js';
import { UserError } from '../../shared/errors.js';
import { errorLines, signatureOf, similarity } from './signature.js';
import { fileStorage, branchStorage } from './storage.js';

const RESOLUTIONS = '.devforge/resolutions.yml';
const FAILED = new Set(['failure', 'timed_out']);

async function collectFailures(ctx) {
  const { inputs, github, event, env } = ctx;
  if (inputs['log-file']) {
    const text = readText(ctx.root, inputs['log-file'], 10 * 1024 * 1024);
    if (text === null) throw new UserError(`Log file ${inputs['log-file']} is missing, too large or not text.`);
    return { runId: env.GITHUB_RUN_ID || 'local', jobs: [{ id: 'log-file', name: inputs['log-file'], step: '', log: text, attempt: env.GITHUB_RUN_ATTEMPT || 1 }] };
  }
  const runId = String(inputs['run-id'] || event.workflow_run?.id || env.GITHUB_RUN_ID || '');
  if (!/^\d+$/.test(runId)) return { skip: 'No workflow run to inspect. Set "run-id" or "log-file".' };
  if (!github.available) return { skip: 'No GitHub token was provided, so job logs cannot be read.' };
  const all = await github.paginate(`/actions/runs/${runId}/jobs?filter=latest`, 'jobs');
  const jobs = [];
  for (const job of all.filter((j) => FAILED.has(j.conclusion)).slice(0, 20)) {
    let log = null;
    try { log = await github.request('GET', `/actions/jobs/${job.id}/logs`, { text: true }); }
    catch (error) { ctx.log.warning(`Could not read the log of job "${job.name}": ${error.message}`); }
    const step = job.steps?.find((s) => FAILED.has(s.conclusion))?.name ?? '';
    jobs.push({ id: job.id, name: job.name, step, log: log?.slice(-2_000_000) ?? null, attempt: job.run_attempt ?? 1 });
  }
  return { runId, jobs };
}

function loadResolutions(ctx) {
  if (!exists(ctx.root, RESOLUTIONS)) return {};
  try {
    const data = parseYaml(readText(ctx.root, RESOLUTIONS) ?? '', RESOLUTIONS) ?? {};
    return typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch (error) { ctx.log.warning(error.message); return {}; }
}

/** Adds the new failures to the history and reports what was already known. */
export function record(history, failures, { runId, resolutions, threshold, maxEntries, retentionDays, now }) {
  const results = [];
  const cutoff = now.getTime() - retentionDays * 86400000;
  history.failures = history.failures.filter((f) => !(Date.parse(f.lastSeen) < cutoff));
  for (const failure of failures) {
    // Counted once per run attempt, so matrix jobs with the same error are one occurrence.
    const runKey = `${runId}/${failure.attempt}`;
    let entry = history.failures.find((f) => f.fingerprint === failure.fingerprint);
    const previousCount = entry ? entry.count - (entry.runs.includes(runKey) ? 1 : 0) : 0;
    const similar = history.failures
      .filter((f) => f !== entry)
      .map((f) => ({ fingerprint: f.fingerprint, score: similarity(failure.signature, f.signature), job: f.job, resolution: resolutions[f.fingerprint] ?? f.resolution ?? null }))
      .filter((s) => s.score >= threshold)
      .sort((a, b) => b.score - a.score).slice(0, 3);
    if (!entry) {
      entry = { fingerprint: failure.fingerprint, signature: failure.signature, job: failure.job, firstSeen: now.toISOString(), count: 0, runs: [], resolution: null };
      history.failures.push(entry);
    }
    if (!entry.runs.includes(runKey)) { entry.count++; entry.runs = [...entry.runs, runKey].slice(-10); }
    entry.lastSeen = now.toISOString();
    if (resolutions[entry.fingerprint]) entry.resolution = String(resolutions[entry.fingerprint]).slice(0, 2000);
    results.push({ ...failure, previousCount, firstSeen: entry.firstSeen, resolution: entry.resolution, similar });
  }
  history.failures.sort((a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen));
  history.failures = history.failures.slice(0, maxEntries);
  return results;
}

async function run(ctx) {
  const options = ctx.options;
  const threshold = numberOption(options, 'similarity-threshold', 0.6, 0.1, 1);
  const maxEntries = numberOption(options, 'max-entries', 500, 1, 5000);
  const retentionDays = numberOption(options, 'retention-days', 365, 1, 3650);
  const notes = [
    'Matching compares error text only. A match is a hint, not proof of the same cause.',
    `History keeps at most ${maxEntries} entries and drops failures not seen for ${retentionDays} days.`,
  ];
  const collected = await collectFailures(ctx);
  if (collected.skip) return { status: 'skipped', summary: collected.skip, findings: [], notes };
  if (!collected.jobs.length) return { summary: 'No failed jobs were found in this run.', findings: [], notes };

  const findings = [];
  const identified = [];
  for (const job of collected.jobs) {
    const lines = job.log === null ? [] : errorLines(job.log);
    const signature = signatureOf(lines);
    if (!signature) { findings.push({ level: 'warning', rule: 'unidentified-failure', message: `Job "${job.name}" failed, but no identifiable error line was found. It was not recorded.` }); continue; }
    identified.push({ ...signature, job: job.name, step: job.step, jobId: job.id, attempt: job.attempt, errors: lines });
  }

  const storageKind = ctx.inputs['vault-storage'] || 'file';
  if (!['file', 'branch'].includes(storageKind)) throw new UserError('"vault-storage" must be "file" or "branch".');
  const storage = storageKind === 'branch'
    ? branchStorage(ctx.github, ctx.inputs['vault-branch'] || 'devforge-data')
    : fileStorage(ctx.root, ctx.inputs['vault-path'] || '.devforge/failure-history.json');

  const results = identified.length ? await storage.update((history) => record(history, identified, {
    runId: collected.runId, resolutions: loadResolutions(ctx), threshold, maxEntries, retentionDays, now: new Date(),
  })) : [];

  for (const r of results) {
    const seen = r.previousCount ? `seen ${r.previousCount} time(s) before (first on ${r.firstSeen.slice(0, 10)})` : 'new failure';
    const known = r.resolution ?? r.similar.find((s) => s.resolution)?.resolution;
    findings.push({
      level: 'error', rule: r.previousCount ? 'recurring-failure' : 'new-failure',
      message: `Job "${r.job}"${r.step ? `, step "${r.step}"` : ''}: ${seen}. Fingerprint ${r.fingerprint}. First error: ${r.errors[0]}`,
      suggestion: known
        ? `${r.resolution ? 'Recorded resolution' : 'Resolution of a similar failure'}: ${known}`
        : `After fixing it, add a line to ${RESOLUTIONS}:  "${r.fingerprint}": "what fixed it"`,
    });
  }
  return {
    summary: `${collected.jobs.length} failed job(s); ${results.filter((r) => r.previousCount).length} seen before. History: ${storage.describe}.`,
    findings, notes,
    sections: [
      { heading: 'Error lines', columns: ['Fingerprint', 'Job', 'Line'], rows: results.flatMap((r) => r.errors.map((e) => [r.fingerprint, r.job, e])) },
      { heading: 'Similar past failures', columns: ['New', 'Similar to', 'Match', 'Resolution'], rows: results.flatMap((r) => r.similar.map((s) => [r.fingerprint, s.fingerprint, `${Math.round(s.score * 100)}%`, s.resolution ?? 'none recorded'])) },
    ],
    data: { failures: results },
  };
}

export default { id: 'failurevault', title: 'FailureVault', run };

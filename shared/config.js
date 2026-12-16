import { readText, exists } from './files.js';
import { parseYaml } from './yaml.js';
import { UserError } from './errors.js';

export const TOOL_IDS = ['failurevault', 'cleanroom', 'workflowwaste', 'configgraph', 'changeradar'];
const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

/**
 * Merges the optional config file with the action inputs.
 * Risky options (running commands, writing to a branch) are deliberately NOT read from the
 * config file: a pull request could change that file. They are action inputs only.
 */
export function loadConfig(root, inputs, warn = () => {}) {
  const file = inputs.config || '.devforge.yml';
  let raw = {};
  if (exists(root, file)) {
    const text = readText(root, file);
    if (text === null) throw new UserError(`Config file ${file} could not be read.`);
    raw = parseYaml(text, file) ?? {};
    if (!isObject(raw)) throw new UserError(`${file} must contain "key: value" settings.`);
  } else if (inputs.config && inputs.config !== '.devforge.yml') {
    throw new UserError(`Config file ${file} was not found.`);
  }
  for (const key of Object.keys(raw)) if (!['tools', 'exclude', 'fail-on'].includes(key)) warn(`Unknown setting "${key}" in ${file} was ignored.`);
  if (raw.tools != null && !isObject(raw.tools)) throw new UserError(`"tools" in ${file} must be a list of tool sections.`);
  const exclude = raw.exclude ?? [];
  if (!Array.isArray(exclude) || exclude.some((e) => typeof e !== 'string')) throw new UserError('"exclude" must be a list of patterns.');

  const tools = {};
  for (const [id, options] of Object.entries(raw.tools ?? {})) {
    if (!TOOL_IDS.includes(id)) { warn(`Unknown tool "${id}" in ${file} was ignored.`); continue; }
    if (options !== null && !isObject(options)) throw new UserError(`Settings for ${id} must be "key: value" pairs.`);
    if (options?.enabled !== undefined && typeof options.enabled !== 'boolean') throw new UserError(`"enabled" for ${id} must be true or false, without quotes.`);
    tools[id] = options ?? {};
  }

  const listed = (inputs.tools ?? '').split(/[\s,]+/).map((t) => t.toLowerCase()).filter(Boolean);
  for (const id of listed) if (id !== 'all' && !TOOL_IDS.includes(id)) throw new UserError(`Unknown tool "${id}". Choose from: ${TOOL_IDS.join(', ')}.`);
  let enabled;
  if (!listed.length) enabled = TOOL_IDS.filter((id) => tools[id]?.enabled !== false);
  else enabled = listed.includes('all') ? [...TOOL_IDS] : TOOL_IDS.filter((id) => listed.includes(id));

  const failOn = inputs['fail-on'] || raw['fail-on'] || 'none';
  if (!['none', 'error', 'warning'].includes(failOn)) throw new UserError('"fail-on" must be none, error or warning.');
  return { enabled, tools, exclude, failOn };
}

/** Reads one numeric tool option, rejecting nonsense values. */
export function numberOption(options, key, fallback, min, max) {
  const value = options[key] ?? fallback;
  if (typeof value !== 'number' || !(value >= min && value <= max)) throw new UserError(`"${key}" must be a number from ${min} to ${max}.`);
  return value;
}
export function listOption(options, key, fallback = []) {
  const value = options[key] ?? fallback;
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) throw new UserError(`"${key}" must be a list of text values.`);
  return value;
}

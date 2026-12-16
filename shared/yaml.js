import { load, loadAll } from './vendor/js-yaml.mjs';
import { UserError } from './errors.js';

export function parseYaml(text, name = 'YAML') {
  try { return load(text) ?? null; }
  catch (e) { throw new UserError(`${name} is not valid YAML: ${e.reason ?? e.message}`); }
}
export function parseYamlAll(text, name = 'YAML') {
  try { return loadAll(text); }
  catch (e) { throw new UserError(`${name} is not valid YAML: ${e.reason ?? e.message}`); }
}

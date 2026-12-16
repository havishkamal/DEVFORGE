import { redact } from './redact.js';

// Workflow commands use %, CR and LF as control characters, so they must be escaped.
const data = (s) => redact(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const prop = (s) => data(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

export function createLogger(write = (line) => process.stdout.write(line + '\n')) {
  const command = (name, message, props = {}) => {
    const p = Object.entries(props).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${prop(v)}`).join(',');
    write(`::${name}${p ? ' ' + p : ''}::${data(message)}`);
  };
  return {
    // The runner ignores leading spaces before "::", so a visible prefix is needed.
    info: (m) => write(redact(m).replace(/\r\n?/g, '\n').replace(/^(\s*)(::|##\[)/gm, '$1> $2')),
    warning: (m, props) => command('warning', m, props),
    error: (m, props) => command('error', m, props),
    notice: (m, props) => command('notice', m, props),
    mask: (secret) => { if (secret) write(`::add-mask::${secret}`); },
  };
}

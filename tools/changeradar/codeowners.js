import { globToRegExp } from '../../shared/glob.js';

/** Parses CODEOWNERS. As on GitHub, the last matching rule wins. */
export function parseCodeowners(text) {
  return text.split('\n').map((l) => l.replace(/(^|\s)#.*$/, '').trim()).filter(Boolean).flatMap((line) => {
    const [pattern, ...owners] = line.split(/\s+/);
    if (/^!|\[/.test(pattern)) return []; // not supported by GitHub either
    const anchored = pattern.startsWith('/') || pattern.slice(0, -1).includes('/');
    const body = pattern.replace(/^\//, '').replace(/\/$/, '');
    const glob = (anchored ? '' : '**/') + body;
    const exact = globToRegExp(glob), under = globToRegExp(`${glob}/**`);
    const directoryOnly = pattern.endsWith('/');
    const singleLevel = body.endsWith('/*');
    return [{ owners, test: (f) => (!directoryOnly && exact.test(f)) || (!singleLevel && under.test(f)) }];
  });
}
export const ownersOf = (rules, file) => rules.findLast((r) => r.test(file))?.owners ?? [];

const SHELL_LANGS = new Set(['bash', 'sh', 'shell', 'zsh', 'console', 'shellsession', 'terminal', '']);
const KNOWN = /^(npm|npx|yarn|pnpm|pip3?|python3?|node|make|docker(-compose)?|bash|sh|cp|cd|pytest|go|cargo|poetry|bundle|mvn|gradle|\.\/)/;

/** Extracts shell commands from fenced blocks and explicit inline-code commands. */
export function commandsIn(markdown) {
  const commands = [];
  const lines = markdown.split('\n');
  let fence = null, cwd = '.', pending = '';
  let outside = null; // the reader left the project; lasts until the next heading
  lines.forEach((raw, i) => {
    const open = raw.match(/^\s*(```+|~~~+)\s*([\w-]*)/);
    if (!fence && open) { fence = { mark: open[1], lang: open[2].toLowerCase() }; cwd = outside ?? '.'; pending = ''; return; }
    if (!fence && /^#{1,6}\s/.test(raw)) outside = null;
    if (fence && raw.trim().startsWith(fence.mark)) { fence = null; return; }

    // In prose, only treat inline code as a command when it starts with a known CLI.
    // This avoids interpreting ordinary filenames, API names, or arbitrary code as shell commands.
    if (!fence) {
      for (const match of raw.matchAll(/`([^`\n]+)`/g)) {
        const command = match[1].trim();
        if (KNOWN.test(command)) commands.push({ text: command, line: i + 1, cwd: outside ?? '.' });
      }
      return;
    }

    if (!SHELL_LANGS.has(fence.lang)) return;
    let line = raw.trim();
    const prompted = /^\$\s+/.test(line);
    if (['console', 'shellsession'].includes(fence.lang) && !prompted && !pending) return; // program output
    line = line.replace(/^\$\s+/, '');
    if (line.endsWith('\\')) { pending += line.slice(0, -1) + ' '; return; }
    line = (pending + line).replace(/(^|\s)#.*$/, '').trim();
    pending = '';
    if (!line || (fence.lang === '' && !prompted && !KNOWN.test(line))) return;
    for (const part of line.split(/\s*(?:&&|;)\s*/).filter(Boolean)) {
      const cd = part.match(/^cd\s+["']?([^"']+?)["']?$/);
      commands.push({ text: part, line: i + 1, cwd });
      if (cd) {
        const away = /^[/~$]/.test(cd[1]);
        cwd = away || /^[/~$]/.test(cwd) ? (away ? cd[1] : `${cwd}/${cd[1]}`) : `${cwd}/${cd[1]}`.replace(/^\.\//, '');
        outside = /^[/~$]/.test(cwd) ? cwd : null;
      }
    }
  });
  return commands;
}

/** Local file links such as [guide](docs/setup.md), ignoring web links and code blocks. */
export function localLinks(markdown) {
  const links = [];
  let inFence = false;
  markdown.split('\n').forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; return; }
    if (inFence) return;
    for (const m of line.replace(/`[^`]*`/g, '').matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?[^)]*\)/g)) {
      const target = m[1].split(/[;?#]/)[0];
      if (!target || /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(target)) continue;
      links.push({ target, line: i + 1 });
    }
  });
  return links;
}

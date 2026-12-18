const SHELL_LANGS = new Set(['bash', 'sh', 'shell', 'zsh', 'console', 'shellsession', 'terminal', '']);
const KNOWN = /^(npm|npx|yarn|pnpm|bun|pip3?|pipx|python3?|uv|poetry|pipenv|conda|node|corepack|make|docker(-compose)?|podman|bash|sh|cp|cd|pytest|go|cargo|rustup|bundle|ruby|gem|composer|php|mvn|gradle|gradlew|dotnet|nuget|mix|rebar3|swift|xcodebuild|cmake|just|task|\.\/)/;
const COMMAND_CAPTURE = /(?:^|[:]\s*|\b(?:run|execute|use|using|with|via|by running|install(?:ation)? (?:using|with)|install dependencies (?:using|with)|install packages (?:using|with)|then run)\s+)((?:npm\s+(?:install|i|ci|test|start|run|build|init|exec)|npx\s+\S+|yarn(?:\s+(?:install|add|run|test|build|start|create|dlx))?|pnpm(?:\s+(?:install|i|add|run|test|build|start|exec|dlx))?|bun(?:\s+(?:install|i|add|run|test|build|start|x))?|(?:pip3?|pipx)\s+(?:install|sync|uninstall)|python3?\s+(?:-m\s+(?:pip|pytest|venv)|[\w./-]+\.py)|uv\s+(?:sync|pip|run|venv)|poetry\s+(?:install|add|run|lock)|pipenv\s+(?:install|sync|run)|conda\s+(?:install|env|create)|bundle\s+(?:install|exec)|gem\s+install|composer\s+(?:install|update|require)|php\s+[\w./-]+\.php|mvn\s+(?:install|package|test|verify)|gradlew?\s+(?:build|test|run|assemble)|dotnet\s+(?:restore|build|test|run|publish)|go\s+(?:mod\s+(?:download|tidy)|build|test|run)|cargo\s+(?:build|test|run|check)|make(?:\s+[\w.-]+)?|docker(?:-compose)?\s+(?:compose\s+)?(?:up|build|pull)|podman\s+(?:build|run)|mix\s+(?:deps.get|compile|test)|swift\s+build|cmake\s+--build|just(?:\s+[\w.-]+)?|task(?:\s+[\w.-]+)?)(?:\s+(?:(?![.!?](?:\s|$)).)*)?)/gi;
const TRAILING_PROSE = /\s+(?:before|after|then|to|for development|for production|and then|once|when you|if you)\b.*$/i;

/** Extract setup commands from code blocks, inline code, and ordinary prose. */
export function commandsIn(markdown) {
  const commands = [];
  const html = markdown.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '\n')
    .replace(/<[^>]+>/g, '\n');
  const lines = html.split('\n');
  let fence = null, cwd = '.', pending = '';
  let outside = null;
  const addProse = (raw, lineNo) => {
    for (const match of raw.matchAll(/`([^`\n]+)`/g)) {
      const command = match[1].trim();
      if (KNOWN.test(command)) commands.push({ text: command, line: lineNo, cwd: outside ?? '.' });
    }
    const plain = raw.replace(/`[^`]*`/g, ' ').replace(/^\s*(?:(?:[-*+])|(?:\d+[.)]))\s+/, '').trim();
    for (const match of plain.matchAll(COMMAND_CAPTURE)) {
      const command = match[1].replace(TRAILING_PROSE, '').replace(/[.,:;]+$/, '').trim();
      if (command && !commands.some((c) => c.line === lineNo && c.text === command)) {
        commands.push({ text: command, line: lineNo, cwd: outside ?? '.' });
      }
    }
  };

  lines.forEach((raw, i) => {
    const open = raw.match(/^\s*(```+|~~~+)\s*([\w-]*)/);
    if (!fence && open) { fence = { mark: open[1], lang: open[2].toLowerCase() }; cwd = outside ?? '.'; pending = ''; return; }
    if (!fence && /^#{1,6}\s/.test(raw)) outside = null;
    if (fence && raw.trim().startsWith(fence.mark)) { fence = null; return; }

    if (!fence) {
      const indented = raw.match(/^(?: {4}|\t)(\S.*)$/);
      if (indented && KNOWN.test(indented[1].trim())) commands.push({ text: indented[1].trim(), line: i + 1, cwd: outside ?? '.' });
      addProse(raw, i + 1);
      return;
    }

    if (!SHELL_LANGS.has(fence.lang)) return;
    let line = raw.trim();
    const prompted = /^\$\s+/.test(line);
    if (['console', 'shellsession'].includes(fence.lang) && !prompted && !pending) return;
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
        cwd = away || /^[/~$]/.test(cwd) ? (away ? cd[1] : cwd + '/' + cd[1]) : cwd + '/' + cd[1];
        outside = /^[/~$]/.test(cwd) ? cwd : null;
      }
    }
  });
  return commands.filter((command, index) => commands.findIndex((item) => item.line === command.line && item.text === command.text && item.cwd === command.cwd) === index);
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

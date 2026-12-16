import { UserError } from './errors.js';

/** A very small GitHub REST client built on Node's built-in fetch. */
export function createGitHub({ token, repository, apiUrl = 'https://api.github.com', fetchImpl = fetch }) {
  const available = Boolean(token && /^[\w.-]+\/[\w.-]+$/.test(repository ?? ''));

  async function request(method, route, { body, text = false, allow404 = false } = {}) {
    if (!available) throw new UserError('GitHub access needs a token and a repository (input "github-token").');
    const response = await fetchImpl(`${apiUrl}/repos/${repository}${route}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`, accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28', 'user-agent': 'devforge',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000),
    });
    if (response.status === 404 && allow404) return null;
    if (!response.ok) {
      const hint = response.status === 403 ? ' Check the "permissions:" block of your workflow.' : '';
      const error = new UserError(`GitHub API ${method} ${route.split('?')[0]} failed with status ${response.status}.${hint}`);
      error.status = response.status;
      throw error;
    }
    return text ? response.text() : response.json();
  }

  async function paginate(route, key, maxPages = 10) {
    const items = [];
    for (let page = 1; page <= maxPages; page++) {
      const json = await request('GET', `${route}${route.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
      const batch = key ? json[key] ?? [] : json;
      items.push(...batch);
      if (batch.length < 100) break;
    }
    return items;
  }
  return { available, request, paginate, repository };
}

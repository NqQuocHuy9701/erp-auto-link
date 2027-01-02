import { pathToFileURL } from 'node:url';

const CACHE_KEY_PREFIX = 'erp-auth-session-';
const MAX_CACHE_AGE_MS = 72 * 60 * 60 * 1000;

export function isExpiredAuthCache(createdAt, now = Date.now()) {
  const timestamp = Date.parse(createdAt);
  return Number.isFinite(timestamp) && now - timestamp > MAX_CACHE_AGE_MS;
}

async function githubRequest(url, token, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...options.headers,
    },
  });
  if (!response.ok) throw new Error(`GitHub Actions cache API returned HTTP ${response.status}.`);
  return response.status === 204 ? null : response.json();
}

export async function pruneExpiredAuthCaches({ token, repository, now = Date.now() }) {
  if (!token || !repository) throw new Error('GITHUB_TOKEN and GITHUB_REPOSITORY are required to prune auth caches.');
  const apiBase = `https://api.github.com/repos/${repository}/actions/caches`;
  const expired = [];
  for (let page = 1; ; page += 1) {
    const data = await githubRequest(`${apiBase}?per_page=100&page=${page}`, token);
    const entries = data.actions_caches ?? [];
    expired.push(...entries.filter((entry) => entry.key?.startsWith(CACHE_KEY_PREFIX) && isExpiredAuthCache(entry.created_at, now)));
    if (entries.length < 100) break;
  }
  for (const entry of expired) await githubRequest(`${apiBase}/${entry.id}`, token, { method: 'DELETE' });
  return { deleted: expired.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await pruneExpiredAuthCaches({
      token: process.env.GITHUB_TOKEN,
      repository: process.env.GITHUB_REPOSITORY,
    });
    console.log(`Expired ERP auth caches deleted: ${result.deleted}.`);
  } catch (error) {
    console.error(`Could not prune expired ERP auth caches: ${error.message}`);
    process.exitCode = 1;
  }
}

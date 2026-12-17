import type { SyncSettings, SyncTombstone } from '../types';
import {
  applyVaultPayload,
  getFullVaultPayload,
  type FolioBackupPayload,
} from './db';

const VAULT_FILENAME = 'folio-sync-vault.json';
const GIST_DESCRIPTION = 'Folio Private Study Sync Vault (auto-managed by Folio PWA)';

export interface SyncRunResult {
  syncedAt: number;
  discoveredGistId?: string;
  itemCount: number;
  flashcardCount: number;
}

/**
 * Intelligent two-way merge across phone & tablet:
 * - Each record resolves by latest timestamp (updatedAt / lastReviewedAt / createdAt)
 * - Soft-delete tombstones win if deletedAt >= record timestamp
 * - Tombstones older than 90 days are pruned to keep payload compact
 */
export function mergeVaultPayloads(
  local: FolioBackupPayload,
  remote: Partial<FolioBackupPayload> | null | undefined
): FolioBackupPayload {
  if (!remote) return local;

  const ninetyDaysAgo = Date.now() - 90 * 24 * 3600 * 1000;
  const tombstoneMap = new Map<string, SyncTombstone>();

  for (const t of [...(local.tombstones || []), ...(remote.tombstones || [])]) {
    if (!t?.id || t.deletedAt < ninetyDaysAgo) continue;
    const key = `${t.table}:${t.id}`;
    const prev = tombstoneMap.get(key);
    if (!prev || t.deletedAt > prev.deletedAt) {
      tombstoneMap.set(key, t);
    }
  }

  function mergeTable<T extends { id: string }>(
    table: SyncTombstone['table'],
    localRows: T[],
    remoteRows: T[] | undefined,
    getTs: (row: T) => number
  ): T[] {
    const map = new Map<string, T>();
    for (const row of [...localRows, ...(remoteRows || [])]) {
      if (!row?.id) continue;
      const grave = tombstoneMap.get(`${table}:${row.id}`);
      const ts = getTs(row);
      if (grave && grave.deletedAt >= ts) {
        continue;
      }
      const existing = map.get(row.id);
      if (!existing || ts > getTs(existing)) {
        map.set(row.id, row);
      }
    }
    return Array.from(map.values());
  }

  return {
    version: 4,
    exportedAt: new Date().toISOString(),
    items: mergeTable('items', local.items, remote.items, (r) => r.updatedAt || r.createdAt || 0),
    outputs: mergeTable('outputs', local.outputs, remote.outputs, (r) => r.updatedAt || r.createdAt || 0),
    flashcards: mergeTable(
      'flashcards',
      local.flashcards,
      remote.flashcards,
      (r) => r.lastReviewedAt || r.createdAt || 0
    ),
    templates: mergeTable('templates', local.templates, remote.templates, (r) => r.createdAt || 0),
    qaMessages: mergeTable('qaMessages', local.qaMessages, remote.qaMessages, (r) => r.createdAt || 0),
    coachMessages: mergeTable(
      'coachMessages',
      local.coachMessages,
      remote.coachMessages,
      (r) => r.createdAt || 0
    ),
    annotations: mergeTable(
      'annotations',
      local.annotations || [],
      remote.annotations,
      (r) => r.updatedAt || 0
    ),
    tombstones: Array.from(tombstoneMap.values()),
  };
}

export async function runCloudSync(settings: SyncSettings): Promise<SyncRunResult> {
  if (settings.provider === 'github-gist') {
    return syncWithGitHubGist(settings);
  }
  if (settings.provider === 'webdav') {
    return syncWithWebDAV(settings);
  }
  throw new Error('尚未启用云同步，请先在设置中选择 GitHub 私有 Gist 或 WebDAV。');
}

/* ============================================================================
 * 1. GitHub Private Gist Sync (Zero Server, Native Browser CORS)
 * ========================================================================== */

interface GistFileEntry {
  content?: string;
  truncated?: boolean;
  raw_url?: string;
}

interface GistResponse {
  id: string;
  files?: Record<string, GistFileEntry>;
}

async function syncWithGitHubGist(settings: SyncSettings): Promise<SyncRunResult> {
  const token = settings.githubToken.trim();
  if (!token) {
    throw new Error('请先填写仅含 gist 权限的 GitHub Token。');
  }

  const headers: HeadersInit = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  let gistId = settings.githubGistId.trim();
  let remotePayload: Partial<FolioBackupPayload> | null = null;

  // Auto-discover existing Folio private vault Gist when setting up a second device
  if (!gistId) {
    const listRes = await fetch('https://api.github.com/gists?per_page=50', { headers });
    if (!listRes.ok) {
      throw new Error(formatGitHubError(listRes.status));
    }
    const gists = (await listRes.json()) as GistResponse[];
    const found = gists.find((g) => Boolean(g.files && VAULT_FILENAME in g.files));
    if (found) {
      gistId = found.id;
    }
  }

  // Fetch remote vault if Gist exists
  if (gistId) {
    const getRes = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
      headers,
    });
    if (getRes.status === 404) {
      gistId = '';
    } else if (!getRes.ok) {
      throw new Error(formatGitHubError(getRes.status));
    } else {
      const gist = (await getRes.json()) as GistResponse;
      const entry = gist.files?.[VAULT_FILENAME];
      if (entry) {
        let rawContent = entry.content || '';
        if (entry.truncated && entry.raw_url) {
          const rawRes = await fetch(entry.raw_url);
          if (rawRes.ok) rawContent = await rawRes.text();
        }
        if (rawContent.trim()) {
          try {
            remotePayload = JSON.parse(rawContent) as Partial<FolioBackupPayload>;
          } catch {
            remotePayload = null;
          }
        }
      }
    }
  }

  const localPayload = await getFullVaultPayload();
  const merged = mergeVaultPayloads(localPayload, remotePayload);
  const serialized = JSON.stringify(merged);

  // Push merged vault back to private secret Gist
  if (gistId) {
    const patchRes = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        description: GIST_DESCRIPTION,
        files: { [VAULT_FILENAME]: { content: serialized } },
      }),
    });
    if (!patchRes.ok) {
      throw new Error(formatGitHubError(patchRes.status));
    }
  } else {
    const createRes = await fetch('https://api.github.com/gists', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        description: GIST_DESCRIPTION,
        public: false,
        files: { [VAULT_FILENAME]: { content: serialized } },
      }),
    });
    if (!createRes.ok) {
      throw new Error(formatGitHubError(createRes.status));
    }
    const created = (await createRes.json()) as GistResponse;
    gistId = created.id;
  }

  await applyVaultPayload(merged);

  return {
    syncedAt: Date.now(),
    discoveredGistId: gistId,
    itemCount: merged.items.length,
    flashcardCount: merged.flashcards.length,
  };
}

function formatGitHubError(status: number): string {
  if (status === 401) return 'GitHub Token 无效或已过期，请重新检查 Token。';
  if (status === 403) return 'GitHub Token 权限不足，请确认勾选了 gist 权限。';
  return `GitHub Gist 同步失败（HTTP ${status}），请稍后重试。`;
}

/* ============================================================================
 * 2. WebDAV Sync (Nextcloud / Alist / CORS-enabled WebDAV)
 * ========================================================================== */

async function syncWithWebDAV(settings: SyncSettings): Promise<SyncRunResult> {
  const baseUrl = settings.webdavUrl.trim();
  if (!baseUrl) {
    throw new Error('请填写 WebDAV 目录地址（例如 https://your-server/dav/folio/）。');
  }

  const fileUrl = baseUrl.endsWith('.json')
    ? baseUrl
    : `${baseUrl.replace(/\/+$/, '')}/${VAULT_FILENAME}`;

  const authHeaders: Record<string, string> = {};
  if (settings.webdavUsername.trim() || settings.webdavPassword) {
    const token = btoa(
      unescape(encodeURIComponent(`${settings.webdavUsername.trim()}:${settings.webdavPassword}`))
    );
    authHeaders.Authorization = `Basic ${token}`;
  }

  let remotePayload: Partial<FolioBackupPayload> | null = null;

  try {
    const getRes = await fetch(fileUrl, { method: 'GET', headers: authHeaders });
    if (getRes.ok) {
      const text = await getRes.text();
      if (text.trim()) {
        remotePayload = JSON.parse(text) as Partial<FolioBackupPayload>;
      }
    } else if (getRes.status !== 404) {
      throw new Error(`WebDAV 读取失败（HTTP ${getRes.status}）`);
    }
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error(
        '无法连接到 WebDAV（可能是目标网盘未开放浏览器跨域 CORS，推荐改用零配置跨域的 GitHub 私有 Gist 同步）。'
      );
    }
    throw err;
  }

  const localPayload = await getFullVaultPayload();
  const merged = mergeVaultPayloads(localPayload, remotePayload);

  const putRes = await fetch(fileUrl, {
    method: 'PUT',
    headers: {
      ...authHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify(merged),
  });

  if (!putRes.ok) {
    throw new Error(`WebDAV 写入失败（HTTP ${putRes.status}），请检查账号密码与目录权限。`);
  }

  await applyVaultPayload(merged);

  return {
    syncedAt: Date.now(),
    itemCount: merged.items.length,
    flashcardCount: merged.flashcards.length,
  };
}

export interface NormalizedAppVersion {
  version: string;
  date?: string;
  size?: number;
  downloadURL: string;
  localizedDescription?: string;
}

export interface NormalizedRepoApp {
  id: string;
  name: string;
  bundleIdentifier: string;
  developerName?: string;
  subtitle?: string;
  iconURL?: string;
  latestVersion: string;
  downloadURL: string;
  size?: number;
  versions: NormalizedAppVersion[];
}

export interface NormalizedRepo {
  url: string;
  name: string;
  subtitle?: string;
  iconURL?: string;
  apps: NormalizedRepoApp[];
  fetchedAt: number;
}

const REPOS_STORAGE_KEY = 'aerosign_saved_repos_v1';

/**
 * Normalizes AltStore v1/v2, ESign, Feather, and Scarlet JSON repositories into one unified shape.
 */
export function normalizeRepoJson(url: string, raw: unknown): NormalizedRepo {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Repo JSON must be an object.');
  }
  const obj = raw as Record<string, unknown>;

  // Repo name
  const name =
    String(
      obj.name ||
        (obj.META as Record<string, unknown> | undefined)?.repoName ||
        new URL(url).hostname
    ).trim();
  const subtitle = obj.subtitle ? String(obj.subtitle) : undefined;
  const metaIcon = (obj.META as Record<string, unknown> | undefined)?.repoIcon;
  const iconURL: string | undefined = obj.iconURL
    ? String(obj.iconURL)
    : typeof metaIcon === 'string'
      ? metaIcon
      : undefined;

  const normalizedApps: NormalizedRepoApp[] = [];

  // AltStore / ESign / Feather format: { apps: [...] }
  if (Array.isArray(obj.apps)) {
    for (let i = 0; i < obj.apps.length; i++) {
      const a = obj.apps[i] as Record<string, unknown>;
      if (!a || typeof a !== 'object') continue;

      const versions: NormalizedAppVersion[] = [];
      if (Array.isArray(a.versions)) {
        for (const v of a.versions as Record<string, unknown>[]) {
          if (v?.downloadURL) {
            versions.push({
              version: String(v.version || '1.0'),
              date: v.date ? String(v.date) : undefined,
              size: typeof v.size === 'number' ? v.size : undefined,
              downloadURL: String(v.downloadURL),
              localizedDescription: v.localizedDescription ? String(v.localizedDescription) : undefined,
            });
          }
        }
      }

      const directDownload = a.downloadURL ? String(a.downloadURL) : versions[0]?.downloadURL;
      if (!directDownload) continue;

      const latestVer = String(a.version || versions[0]?.version || '1.0');
      if (versions.length === 0) {
        versions.push({
          version: latestVer,
          size: typeof a.size === 'number' ? a.size : undefined,
          downloadURL: directDownload,
        });
      }

      normalizedApps.push({
        id: `${url}#${i}`,
        name: String(a.name || 'Unnamed App'),
        bundleIdentifier: String(a.bundleIdentifier || a.bundleID || ''),
        developerName: a.developerName ? String(a.developerName) : undefined,
        subtitle: a.subtitle
          ? String(a.subtitle)
          : a.localizedDescription
            ? String(a.localizedDescription).slice(0, 110)
            : undefined,
        iconURL: a.iconURL ? String(a.iconURL) : undefined,
        latestVersion: latestVer,
        downloadURL: directDownload,
        size: typeof a.size === 'number' ? a.size : versions[0]?.size,
        versions,
      });
    }
  } else {
    // Scarlet categorized format: { META: {...}, "Tweaked": [...], "Games": [...] }
    for (const [key, val] of Object.entries(obj)) {
      if (key === 'META' || !Array.isArray(val)) continue;
      for (let i = 0; i < val.length; i++) {
        const a = val[i] as Record<string, unknown>;
        if (!a || typeof a !== 'object' || !a.down) continue;
        const ver = String(a.version || '1.0');
        const dl = String(a.down);
        normalizedApps.push({
          id: `${url}#${key}#${i}`,
          name: String(a.name || 'Unnamed App'),
          bundleIdentifier: String(a.bundleID || ''),
          developerName: a.dev ? String(a.dev) : key,
          subtitle: a.description ? String(a.description).slice(0, 110) : key,
          iconURL: a.icon ? String(a.icon) : undefined,
          latestVersion: ver,
          downloadURL: dl,
          versions: [{ version: ver, downloadURL: dl }],
        });
      }
    }
  }

  return {
    url,
    name,
    subtitle,
    iconURL,
    apps: normalizedApps,
    fetchedAt: Date.now(),
  };
}

export function loadSavedRepos(): NormalizedRepo[] {
  try {
    const raw = localStorage.getItem(REPOS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveReposToStorage(repos: NormalizedRepo[]): void {
  localStorage.setItem(REPOS_STORAGE_KEY, JSON.stringify(repos));
}

import React, { useMemo, useState } from 'react';
import { DownloadCloud, Plus, RefreshCw, Search, Trash2, Sparkles } from 'lucide-react';
import type { Translations } from '../i18n/translations';
import { fetchRepoProxy } from '../lib/api';
import {
  type NormalizedRepo,
  type NormalizedRepoApp,
  normalizeRepoJson,
} from '../lib/repoParser';

interface ReposTabProps {
  t: Translations;
  repos: NormalizedRepo[];
  onSaveRepos: (repos: NormalizedRepo[]) => void;
  onPickAppForSigning: (app: {
    url: string;
    name: string;
    bundleId: string;
    version: string;
    iconUrl?: string;
  }) => void;
}

export const ReposTab: React.FC<ReposTabProps> = ({
  t,
  repos,
  onSaveRepos,
  onPickAppForSigning,
}) => {
  const [repoUrl, setRepoUrl] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedVersions, setSelectedVersions] = useState<Record<string, string>>({});

  const handleAddRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = repoUrl.trim();
    if (!cleaned) return;

    setLoading(true);
    setError(null);
    try {
      const rawJson = await fetchRepoProxy(cleaned);
      const normalized = normalizeRepoJson(cleaned, rawJson);
      const updated = [normalized, ...repos.filter((r) => r.url !== cleaned)];
      onSaveRepos(updated);
      setRepoUrl('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load repo JSON.');
    } finally {
      setLoading(false);
    }
  };

  const handleRefresh = async (url: string) => {
    setLoading(true);
    setError(null);
    try {
      const rawJson = await fetchRepoProxy(url);
      const normalized = normalizeRepoJson(url, rawJson);
      onSaveRepos(repos.map((r) => (r.url === url ? normalized : r)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Refresh failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteRepo = (url: string) => {
    onSaveRepos(repos.filter((r) => r.url !== url));
  };

  const allApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list: Array<{ repoName: string; app: NormalizedRepoApp }> = [];
    for (const r of repos) {
      for (const app of r.apps) {
        if (
          !q ||
          app.name.toLowerCase().includes(q) ||
          app.bundleIdentifier.toLowerCase().includes(q) ||
          (app.subtitle || '').toLowerCase().includes(q)
        ) {
          list.push({ repoName: r.name, app });
        }
      }
    }
    return list;
  }, [repos, search]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl lg:text-3xl font-bold tracking-tight brand-gradient-text">{t.repos.title}</h1>
        <p className="text-xs lg:text-sm text-white/60 mt-1 leading-relaxed">{t.repos.subtitle}</p>
      </div>

      {/* Add Repo Input */}
      <form onSubmit={handleAddRepo} className="aura-card rounded-[28px] p-4 space-y-2.5">
        <div className="flex gap-2">
          <input
            type="url"
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            placeholder={t.repos.urlPlaceholder}
            required
            className="flex-1 h-11 px-3.5 rounded-2xl aura-input text-xs"
          />
          <button
            type="submit"
            disabled={loading}
            className="h-11 px-4 rounded-2xl aura-btn-primary disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{loading ? '...' : t.repos.addRepo}</span>
          </button>
        </div>

        {error && <p className="text-xs text-[#FF6961] px-1">{error}</p>}

        {/* Added Repos Chips */}
        {repos.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {repos.map((r) => (
              <div
                key={r.url}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl bg-white/[0.07] text-[11px]"
              >
                <span className="font-medium max-w-[140px] truncate">{r.name}</span>
                <span className="text-white/45">({r.apps.length})</span>
                <button
                  type="button"
                  onClick={() => handleRefresh(r.url)}
                  aria-label={t.repos.refresh}
                  className="text-white/60 hover:text-white"
                >
                  <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteRepo(r.url)}
                  aria-label={t.common.delete}
                  className="text-[#FF6961]"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </form>

      {/* Search */}
      {repos.length > 0 && (
        <div className="relative">
          <Search className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.repos.searchPlaceholder}
            className="w-full h-11 pl-10 pr-4 rounded-2xl bg-white/[0.06] border border-white/10 text-sm focus:outline-none focus:border-[#0A84FF]"
          />
        </div>
      )}

      {/* App List */}
      {repos.length === 0 ? (
        <div className="glass-card rounded-3xl p-8 text-center space-y-2">
          <DownloadCloud className="w-8 h-8 text-white/30 mx-auto" />
          <p className="text-xs text-white/55 leading-relaxed">{t.repos.noRepos}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {allApps.slice(0, 80).map(({ repoName, app }) => {
            const chosenUrl = selectedVersions[app.id] || app.downloadURL;
            const chosenVerObj =
              app.versions.find((v) => v.downloadURL === chosenUrl) || app.versions[0];

            return (
              <div
                key={app.id}
                className="aura-card aura-card-interactive rounded-[24px] p-3.5 flex items-center gap-3"
              >
                {app.iconURL ? (
                  <img
                    src={app.iconURL}
                    alt={app.name}
                    loading="lazy"
                    className="w-13 h-13 rounded-[14px] object-cover bg-white/10 shrink-0"
                  />
                ) : (
                  <div className="w-13 h-13 rounded-[14px] bg-gradient-to-br from-[#0A84FF] to-indigo-600 flex items-center justify-center font-bold text-lg shrink-0">
                    {app.name.slice(0, 1).toUpperCase()}
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-sm truncate">{app.name}</div>
                  <div className="text-[11px] text-white/50 truncate">
                    {repoName} • v{chosenVerObj?.version || app.latestVersion}
                  </div>
                  {app.versions.length > 1 && (
                    <select
                      value={chosenUrl}
                      onChange={(e) =>
                        setSelectedVersions((prev) => ({ ...prev, [app.id]: e.target.value }))
                      }
                      className="mt-1 bg-black/50 border border-white/10 rounded-lg px-2 py-0.5 text-[10px] text-white/80"
                    >
                      {app.versions.slice(0, 10).map((v) => (
                        <option key={`${app.id}-${v.version}-${v.downloadURL}`} value={v.downloadURL}>
                          v{v.version}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onPickAppForSigning({
                      url: chosenUrl,
                      name: app.name,
                      bundleId: app.bundleIdentifier,
                      version: chosenVerObj?.version || app.latestVersion,
                      iconUrl: app.iconURL,
                    })
                  }
                  className="shrink-0 h-10 px-3.5 rounded-2xl bg-[#0A84FF] active:scale-95 transition text-xs font-semibold flex items-center gap-1"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t.repos.signNow}</span>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

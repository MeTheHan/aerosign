import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  FolderGit2,
  KeyRound,
  Laptop,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { detectDefaultLang, translations, type Lang } from './i18n/translations';
import { fetchPublicConfig, type PublicConfig } from './lib/api';
import {
  deleteVaultCert,
  listVaultCerts,
  saveVaultCert,
  type StoredVaultCert,
} from './lib/crypto';
import { loadSavedRepos, saveReposToStorage, type NormalizedRepo } from './lib/repoParser';
import { SignTab, type PrefilledRepoApp } from './components/SignTab';
import { ReposTab } from './components/ReposTab';
import { CertsTab } from './components/CertsTab';
import { UdidTab } from './components/UdidTab';
import { TutorialModal } from './components/TutorialModal';

type TabKey = 'sign' | 'repos' | 'certs' | 'udid';

const ACTIVE_CERT_KEY = 'aerosign_active_cert_id';
const SAVED_UDID_KEY = 'aerosign_udid';
const SAVED_PRODUCT_KEY = 'aerosign_device_product';
const SAVED_IOS_KEY = 'aerosign_device_ios';

export const App: React.FC = () => {
  const [lang, setLang] = useState<Lang>(detectDefaultLang);
  const [tab, setTab] = useState<TabKey>('sign');
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [certs, setCerts] = useState<StoredVaultCert[]>([]);
  const [activeCertId, setActiveCertId] = useState<string | null>(() =>
    localStorage.getItem(ACTIVE_CERT_KEY)
  );
  const [repos, setRepos] = useState<NormalizedRepo[]>(() => loadSavedRepos());
  const [prefilledApp, setPrefilledApp] = useState<PrefilledRepoApp | null>(null);
  const [savedUdid, setSavedUdid] = useState<string>(() => localStorage.getItem(SAVED_UDID_KEY) || '');
  const [deviceProduct, setDeviceProduct] = useState<string>(
    () => localStorage.getItem(SAVED_PRODUCT_KEY) || ''
  );
  const [deviceIos, setDeviceIos] = useState<string>(() => localStorage.getItem(SAVED_IOS_KEY) || '');
  const [tutorialOpen, setTutorialOpen] = useState(false);

  const t = translations[lang];
  const currentUrl = typeof window !== 'undefined' ? window.location.origin : '';

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const handleToggleLang = (next: Lang) => {
    setLang(next);
    localStorage.setItem('aerosign_lang', next);
    document.documentElement.lang = next;
  };

  // Handle iOS .mobileconfig UDID callback redirect query params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramTab = params.get('tab');
    const udid = params.get('udid');
    const product = params.get('product');
    const ios = params.get('ios');

    if (paramTab === 'udid') setTab('udid');
    if (udid) {
      setSavedUdid(udid);
      localStorage.setItem(SAVED_UDID_KEY, udid);
    }
    if (product) {
      setDeviceProduct(product);
      localStorage.setItem(SAVED_PRODUCT_KEY, product);
    }
    if (ios) {
      setDeviceIos(ios);
      localStorage.setItem(SAVED_IOS_KEY, ios);
    }
    if (paramTab || udid) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  // Load Vault certs & Worker public config
  useEffect(() => {
    listVaultCerts()
      .then((list) => {
        setCerts(list);
        if (list.length > 0 && (!activeCertId || !list.some((c) => c.id === activeCertId))) {
          setActiveCertId(list[0].id);
          localStorage.setItem(ACTIVE_CERT_KEY, list[0].id);
        }
      })
      .catch(() => {});

    fetchPublicConfig()
      .then(setConfig)
      .catch(() => {
        setConfig(null);
      });
  }, []);

  const activeCert = certs.find((c) => c.id === activeCertId) || certs[0] || null;

  const handleSelectCert = (id: string) => {
    setActiveCertId(id);
    localStorage.setItem(ACTIVE_CERT_KEY, id);
  };

  const handleAddCert = async (cert: StoredVaultCert) => {
    await saveVaultCert(cert);
    setCerts((prev) => [cert, ...prev]);
    handleSelectCert(cert.id);
  };

  const handleUpdateCert = async (cert: StoredVaultCert) => {
    await saveVaultCert(cert);
    setCerts((prev) => prev.map((c) => (c.id === cert.id ? cert : c)));
  };

  const handleDeleteCert = async (id: string) => {
    await deleteVaultCert(id);
    setCerts((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (activeCertId === id) {
        const nextActive = next[0]?.id || null;
        setActiveCertId(nextActive);
        if (nextActive) localStorage.setItem(ACTIVE_CERT_KEY, nextActive);
        else localStorage.removeItem(ACTIVE_CERT_KEY);
      }
      return next;
    });
  };

  const handleSaveRepos = (updated: NormalizedRepo[]) => {
    setRepos(updated);
    saveReposToStorage(updated);
  };

  const handleSaveUdid = (udid: string) => {
    setSavedUdid(udid);
    localStorage.setItem(SAVED_UDID_KEY, udid);
  };

  const handlePickAppForSigning = (app: PrefilledRepoApp) => {
    setPrefilledApp(app);
    setTab('sign');
  };

  const clearPrefilled = useCallback(() => setPrefilledApp(null), []);

  const navItems: Array<{
    key: TabKey;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { key: 'sign', label: t.tabs.sign, icon: <Sparkles className="w-5 h-5" /> },
    {
      key: 'repos',
      label: t.tabs.repos,
      icon: <FolderGit2 className="w-5 h-5" />,
      badge: repos.length > 0 ? repos.length : undefined,
    },
    {
      key: 'certs',
      label: t.tabs.certs,
      icon: <KeyRound className="w-5 h-5" />,
      badge: certs.length > 0 ? certs.length : undefined,
    },
    { key: 'udid', label: t.tabs.udid, icon: <Smartphone className="w-5 h-5" /> },
  ];

  return (
    <div className="relative min-h-[100dvh] bg-[#06070C] text-white overflow-x-clip">
      {/* SwiftUI Aura Glassmorphism Ambient Background */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden z-0">
        <div className="aura-orb-1 absolute -top-28 -left-24 w-[420px] h-[420px] rounded-full bg-[#0A84FF]/22 blur-[110px]" />
        <div className="aura-orb-2 absolute top-[28%] -right-28 w-[440px] h-[440px] rounded-full bg-[#6366F1]/18 blur-[120px]" />
        <div className="aura-orb-3 absolute -bottom-32 left-[22%] w-[380px] h-[380px] rounded-full bg-[#38BDF8]/12 blur-[115px]" />
      </div>

      {/* Responsive SwiftUI Split-View (Desktop) / Native iOS Shell (Mobile) */}
      <div className="relative z-10 max-w-[1120px] mx-auto min-h-[100dvh] flex flex-col lg:flex-row lg:gap-7 lg:px-6 lg:py-6">
        {/* DESKTOP LEFT SIDEBAR (SwiftUI macOS / iPadOS Style) */}
        <aside className="hidden lg:flex lg:w-[276px] lg:shrink-0 flex-col gap-4 sticky top-6 self-start h-[calc(100vh-3rem)]">
          <div className="aura-sidebar rounded-[28px] p-5 flex flex-col justify-between h-full overflow-y-auto no-scrollbar">
            <div className="space-y-6">
              {/* Brand Header */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="relative">
                    <img
                      src="/icon-192.png"
                      alt="AeroSign"
                      className="w-10 h-10 rounded-[13px] shadow-lg shadow-[#0A84FF]/35 ring-1 ring-white/15"
                    />
                    <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#30D158] ring-2 ring-[#0E101A]" />
                  </div>
                  <div>
                    <div className="text-[17px] font-bold tracking-tight brand-gradient-text leading-tight">
                      AeroSign
                    </div>
                    <div className="text-[11px] text-white/50 flex items-center gap-1 mt-0.5">
                      <Laptop className="w-3 h-3 text-[#60A5FA]" />
                      <span>{t.common.desktopStudioBadge}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* SwiftUI Sidebar Navigation */}
              <nav aria-label="Sidebar Navigation" className="space-y-1.5">
                {navItems.map((item) => {
                  const active = tab === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setTab(item.key)}
                      className={`w-full h-11 px-3.5 rounded-2xl flex items-center justify-between text-sm font-semibold transition-all duration-200 ${
                        active
                          ? 'bg-gradient-to-r from-[#0A84FF]/30 to-[#6366F1]/25 text-white border border-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
                          : 'text-white/60 hover:text-white hover:bg-white/[0.06] border border-transparent'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <span className={active ? 'text-[#60A5FA]' : 'text-white/50'}>
                          {item.icon}
                        </span>
                        <span>{item.label}</span>
                      </span>
                      {item.badge !== undefined && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/10 text-white/80 tabular-nums">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              {/* Language & Quota Widget */}
              <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-white/55">Language / Dil</span>
                  <div className="flex p-0.5 rounded-full bg-black/45 border border-white/[0.08]">
                    <button
                      type="button"
                      onClick={() => handleToggleLang('en')}
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold transition ${
                        lang === 'en' ? 'bg-[#0A84FF] text-white' : 'text-white/55 hover:text-white'
                      }`}
                    >
                      EN
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleLang('tr')}
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold transition ${
                        lang === 'tr' ? 'bg-[#0A84FF] text-white' : 'text-white/55 hover:text-white'
                      }`}
                    >
                      TR
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setTutorialOpen(true)}
                  className="w-full h-9 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-semibold text-white/85 flex items-center justify-center gap-1.5 transition active:scale-[0.98]"
                >
                  <BookOpen className="w-3.5 h-3.5 text-[#60A5FA]" />
                  <span>{t.common.guideButton}</span>
                </button>

                {config && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-white/55">{t.common.quota}</span>
                      <span className="font-semibold text-[#60A5FA] tabular-nums">
                        {config.quota.remainingPercent}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#0A84FF] to-[#6366F1]"
                        style={{ width: `${config.quota.remainingPercent}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* PC → iPhone Instant QR Companion Card */}
            <div className="mt-5 rounded-2xl bg-gradient-to-b from-white/[0.07] to-white/[0.02] border border-white/[0.1] p-3.5 text-center space-y-2.5">
              <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-white/90">
                <QrCode className="w-3.5 h-3.5 text-[#60A5FA]" />
                <span>{t.common.desktopCompanionTitle}</span>
              </div>
              <div className="bg-white p-2.5 rounded-2xl inline-block shadow-lg">
                <QRCodeSVG value={currentUrl || 'https://aerosign.app'} size={108} level="M" />
              </div>
              <p className="text-[11px] text-white/55 leading-snug">
                {t.common.desktopCompanionDesc}
              </p>
            </div>
          </div>
        </aside>

        {/* MAIN COLUMN (Mobile Fullscreen Shell + Desktop Stage) */}
        <div className="flex-1 flex flex-col w-full max-w-[480px] lg:max-w-none mx-auto">
          {/* MOBILE STICKY HEADER (Hidden on Desktop where Sidebar owns it) */}
          <header className="lg:hidden sticky top-0 z-30 safe-pt px-4 pb-3 bg-[#06070C]/75 backdrop-blur-2xl border-b border-white/[0.08]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <img
                  src="/icon-192.png"
                  alt="AeroSign"
                  className="w-8 h-8 rounded-[10px] shadow-md shadow-[#0A84FF]/35 ring-1 ring-white/15"
                />
                <div>
                  <div className="text-[15px] font-bold leading-tight tracking-tight flex items-center gap-1.5">
                    <span className="brand-gradient-text">AeroSign</span>
                    <ShieldCheck className="w-3.5 h-3.5 text-[#30D158]" />
                  </div>
                  <div className="text-[10px] text-white/50">{t.appTagline}</div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTutorialOpen(true)}
                  aria-label={t.common.guideButton}
                  title={t.common.guideButton}
                  className="w-8 h-8 rounded-full bg-white/[0.07] border border-white/[0.1] flex items-center justify-center text-[#60A5FA] active:scale-95 transition"
                >
                  <BookOpen className="w-4 h-4" />
                </button>

                {config && (
                  <div
                    title={`${config.quota.usedMinutes}/${config.quota.limitMinutes} min`}
                    className="px-2 py-1 rounded-full bg-white/[0.07] border border-white/[0.1] text-[10px] font-semibold text-white/75 tabular-nums"
                  >
                    {config.quota.remainingPercent}%
                  </div>
                )}

                <div className="flex p-0.5 rounded-full bg-white/[0.07] border border-white/[0.1]">
                  <button
                    type="button"
                    onClick={() => handleToggleLang('en')}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition ${
                      lang === 'en' ? 'bg-[#0A84FF] text-white shadow' : 'text-white/55'
                    }`}
                  >
                    EN
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleLang('tr')}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition ${
                      lang === 'tr' ? 'bg-[#0A84FF] text-white shadow' : 'text-white/55'
                    }`}
                  >
                    TR
                  </button>
                </div>
              </div>
            </div>
          </header>

          {/* Animated Tab Stage */}
          <main className="flex-1 px-4 lg:px-2 pt-4 lg:pt-2 pb-28 lg:pb-10">
            <div key={tab} className="animate-swift-in">
              {tab === 'sign' && (
                <SignTab
                  t={t}
                  config={config}
                  activeCert={activeCert}
                  savedUdid={savedUdid}
                  prefilledApp={prefilledApp}
                  onClearPrefilled={clearPrefilled}
                  onGoToCerts={() => setTab('certs')}
                  onOpenTutorial={() => setTutorialOpen(true)}
                />
              )}
              {tab === 'repos' && (
                <ReposTab
                  t={t}
                  repos={repos}
                  onSaveRepos={handleSaveRepos}
                  onPickAppForSigning={handlePickAppForSigning}
                />
              )}
              {tab === 'certs' && (
                <CertsTab
                  t={t}
                  certs={certs}
                  activeCertId={activeCert?.id || null}
                  savedUdid={savedUdid}
                  onSelectCert={handleSelectCert}
                  onAddCert={handleAddCert}
                  onUpdateCert={handleUpdateCert}
                  onDeleteCert={handleDeleteCert}
                />
              )}
              {tab === 'udid' && (
                <UdidTab
                  t={t}
                  savedUdid={savedUdid}
                  deviceProduct={deviceProduct}
                  deviceIos={deviceIos}
                  activeCert={activeCert}
                  onSaveUdid={handleSaveUdid}
                />
              )}
            </div>

            {/* Subtle Safari PWA tip on mobile */}
            <p className="lg:hidden text-[11px] text-center text-white/35 mt-7 px-3 leading-relaxed">
              {t.common.pwaHint}
            </p>
          </main>

          {/* MOBILE FROSTED BOTTOM TAB BAR */}
          <nav
            aria-label="Main Navigation"
            className="lg:hidden fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[480px] z-40 glass-bar safe-pb pt-2 px-3"
          >
            <div className="grid grid-cols-4 gap-1">
              {navItems.map((item) => {
                const active = tab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTab(item.key)}
                    className={`min-h-[48px] rounded-2xl flex flex-col items-center justify-center gap-0.5 transition-all duration-200 active:scale-95 ${
                      active ? 'text-[#409CFF] bg-[#0A84FF]/12' : 'text-white/45'
                    }`}
                  >
                    {item.icon}
                    <span className="text-[10px] font-semibold tracking-tight">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        </div>
      </div>

      {/* Interactive IPA-to-App Beginner Tutorial Modal */}
      <TutorialModal
        open={tutorialOpen}
        t={t}
        onClose={() => setTutorialOpen(false)}
        onGoToCerts={() => setTab('certs')}
      />
    </div>
  );
};

export default App;

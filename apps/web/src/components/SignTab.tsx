import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Download,
  FileArchive,
  Image as ImageIcon,
  Link as LinkIcon,
  Lock,
  Package,
  QrCode,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Wrench,
  XCircle,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { Translations } from '../i18n/translations';
import { inspectIpaFile, type ParsedIpaMetadata } from '../lib/ipaParser';
import { encryptSigningEnvelope, type StoredVaultCert } from '../lib/crypto';
import {
  createSigningJob,
  pollJobStatus,
  startSigningJob,
  uploadExtraAsset,
  uploadIpaChunks,
  type JobStatusResponse,
  type PublicConfig,
} from '../lib/api';
import { SwiftToggle } from './SwiftToggle';
import { TurnstileWidget } from './TurnstileWidget';

export interface PrefilledRepoApp {
  url: string;
  name: string;
  bundleId: string;
  version: string;
  iconUrl?: string;
}

interface SignTabProps {
  t: Translations;
  config: PublicConfig | null;
  activeCert: StoredVaultCert | null;
  savedUdid: string;
  prefilledApp: PrefilledRepoApp | null;
  onClearPrefilled: () => void;
  onGoToCerts: () => void;
  onOpenTutorial: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const SignTab: React.FC<SignTabProps> = ({
  t,
  config,
  activeCert,
  savedUdid,
  prefilledApp,
  onClearPrefilled,
  onGoToCerts,
  onOpenTutorial,
}) => {
  const [sourceMode, setSourceMode] = useState<'upload' | 'url'>('upload');
  const [ipaFile, setIpaFile] = useState<File | null>(null);
  const [ipaMeta, setIpaMeta] = useState<ParsedIpaMetadata | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [ipaUrl, setIpaUrl] = useState('');
  const [previewIconUrl, setPreviewIconUrl] = useState<string | null>(null);

  // Advanced patching options
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customBundleId, setCustomBundleId] = useState('');
  const [customVersion, setCustomVersion] = useState('');
  const [minOsVersion, setMinOsVersion] = useState('');
  const [customIconFile, setCustomIconFile] = useState<File | null>(null);
  const [tweakFile, setTweakFile] = useState<File | null>(null);
  const [removePlugins, setRemovePlugins] = useState(true);
  const [removeWatch, setRemoveWatch] = useState(true);
  const [enableFileSharing, setEnableFileSharing] = useState(false);
  const [removeSupportedDevices, setRemoveSupportedDevices] = useState(false);
  const [fastCompression, setFastCompression] = useState(true);

  // Active signing job state
  const [submitting, setSubmitting] = useState(false);
  const [localStage, setLocalStage] = useState<string | null>(null);
  const [localProgress, setLocalProgress] = useState<number>(0);
  const [jobState, setJobState] = useState<JobStatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedOta, setCopiedOta] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const pollRef = useRef<number | null>(null);

  useEffect(() => {
    if (!prefilledApp) return;
    setSourceMode('url');
    setIpaUrl(prefilledApp.url);
    setCustomName(prefilledApp.name);
    setCustomBundleId(prefilledApp.bundleId);
    setCustomVersion(prefilledApp.version);
    setPreviewIconUrl(prefilledApp.iconUrl || null);
    setIpaFile(null);
    setIpaMeta(null);
    setJobState(null);
    setError(null);
    onClearPrefilled();
  }, [prefilledApp, onClearPrefilled]);

  useEffect(() => {
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, []);

  const handlePickIpa = async (file: File | null) => {
    if (!file) return;
    setSourceMode('upload');
    setIpaFile(file);
    setError(null);
    setJobState(null);
    setInspecting(true);
    try {
      const meta = await inspectIpaFile(file);
      setIpaMeta(meta);
      setCustomName(meta.appName);
      setCustomBundleId(meta.bundleId);
      setCustomVersion(meta.bundleVersion);
      setMinOsVersion(meta.minOsVersion);
      setPreviewIconUrl(meta.iconDataUrl);
    } catch (err) {
      setIpaMeta(null);
      setError(err instanceof Error ? err.message : 'Could not inspect IPA file.');
    } finally {
      setInspecting(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handlePickIpa(file);
  };

  const handleResetJob = () => {
    if (pollRef.current) window.clearInterval(pollRef.current);
    setJobState(null);
    setLocalStage(null);
    setLocalProgress(0);
    setError(null);
  };

  const handleCopyOta = async (url: string) => {
    await navigator.clipboard.writeText(url);
    setCopiedOta(true);
    setTimeout(() => setCopiedOta(false), 1800);
  };

  const handleSign = async () => {
    if (!activeCert) {
      onGoToCerts();
      return;
    }
    if (!config?.configured || !config.signingPublicKey) {
      setError(t.common.notConfiguredDesc);
      return;
    }
    if (sourceMode === 'upload' && !ipaFile) return;
    if (sourceMode === 'url' && !ipaUrl.trim()) return;

    setSubmitting(true);
    setError(null);
    setJobState(null);

    try {
      setLocalStage(t.sign.encrypting);
      setLocalProgress(8);
      const encryptedEnvelope = await encryptSigningEnvelope(config.signingPublicKey, {
        p12Base64: activeCert.p12Base64,
        provisionBase64: activeCert.provisionBase64,
        password: activeCert.password,
        options: {
          appName: customName.trim() || undefined,
          bundleId: customBundleId.trim() || undefined,
          bundleVersion: customVersion.trim() || undefined,
          minOsVersion: minOsVersion.trim() || undefined,
          removePlugins,
          removeWatch,
          enableFileSharing,
          removeSupportedDevices,
          fastCompression,
        },
      });

      const chunkSizeMb = config.chunkSizeMb || 40;
      const uploadParts =
        sourceMode === 'upload' && ipaFile
          ? Math.max(1, Math.ceil(ipaFile.size / (chunkSizeMb * 1024 * 1024)))
          : 0;

      const created = await createSigningJob({
        sourceType: sourceMode,
        sourceUrl: sourceMode === 'url' ? ipaUrl.trim() : undefined,
        encryptedEnvelope,
        appName: customName.trim() || ipaMeta?.appName,
        bundleId: customBundleId.trim() || ipaMeta?.bundleId,
        bundleVersion: customVersion.trim() || ipaMeta?.bundleVersion,
        fileSize: ipaFile?.size,
        uploadParts,
        turnstileToken: turnstileToken || undefined,
      });
      setTurnstileReset((n) => n + 1);

      if (sourceMode === 'upload' && ipaFile) {
        await uploadIpaChunks(
          created.jobId,
          created.token,
          ipaFile,
          chunkSizeMb,
          (partNum, totalParts, pct) => {
            setLocalStage(`${t.sign.uploadingChunk} (${partNum}/${totalParts})...`);
            setLocalProgress(10 + Math.round(pct * 0.25));
          }
        );
      }

      if (customIconFile || tweakFile) {
        setLocalStage(t.sign.uploadingExtras);
        if (customIconFile) {
          await uploadExtraAsset(created.jobId, created.token, 'icon', customIconFile);
        }
        if (tweakFile) {
          const kind = tweakFile.name.toLowerCase().endsWith('.deb') ? 'deb' : 'dylib';
          await uploadExtraAsset(created.jobId, created.token, kind, tweakFile);
        }
      }

      setLocalStage(t.sign.startingRunner);
      setLocalProgress(38);
      await startSigningJob(created.jobId, created.token);

      const poll = async () => {
        try {
          const status = await pollJobStatus(created.jobId, created.token);
          setJobState(status);
          if (status.status === 'ready' || status.status === 'failed') {
            if (pollRef.current) window.clearInterval(pollRef.current);
            setSubmitting(false);
            setLocalStage(null);
          }
        } catch {
          // Retry silently on transient blips
        }
      };

      await poll();
      pollRef.current = window.setInterval(poll, 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signing failed.');
      setSubmitting(false);
      setLocalStage(null);
    }
  };

  const udidMatches =
    savedUdid &&
    activeCert &&
    (activeCert.summary.isEnterprise ||
      activeCert.summary.provisionedDevices.some(
        (d) => d.toLowerCase() === savedUdid.toLowerCase()
      ));

  const remainingMinutes = jobState?.expiresAt
    ? Math.max(1, Math.ceil((jobState.expiresAt - Date.now()) / 60000))
    : 45;

  // --- READY / RESULT VIEW (With Wireless PC → iPhone QR Handoff!) ---
  if (jobState?.status === 'ready' && jobState.install) {
    return (
      <div className="space-y-4 animate-swift-in">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
          {/* Primary Install Card */}
          <div className="md:col-span-3 aura-card rounded-[28px] p-6 text-center space-y-5 flex flex-col justify-center">
            <div className="relative mx-auto w-22 h-22">
              {jobState.install.iconUrl || previewIconUrl ? (
                <img
                  src={jobState.install.iconUrl || previewIconUrl || ''}
                  alt={jobState.appName || 'App'}
                  className="w-22 h-22 rounded-[22px] object-cover shadow-2xl shadow-black/60 mx-auto"
                />
              ) : (
                <div className="w-22 h-22 rounded-[22px] bg-gradient-to-br from-[#0A84FF] to-indigo-600 flex items-center justify-center mx-auto shadow-2xl">
                  <Package className="w-10 h-10 text-white" />
                </div>
              )}
              <div className="absolute -bottom-1.5 -right-1.5 w-8 h-8 rounded-full bg-[#30D158] border-4 border-[#0e1018] flex items-center justify-center">
                <CheckCircle2 className="w-4 h-4 text-black" />
              </div>
            </div>

            <div>
              <h2 className="text-xl font-bold brand-gradient-text">
                {jobState.appName || 'Signed App'}
              </h2>
              <p className="text-xs text-white/55 font-mono mt-0.5">
                {jobState.bundleId} • v{jobState.bundleVersion}
                {jobState.fileSize ? ` • ${formatBytes(jobState.fileSize)}` : ''}
              </p>
            </div>

            <div className="space-y-2.5 pt-1">
              <a
                href={jobState.install.itmsUrl}
                className="w-full h-14 rounded-2xl aura-btn-success text-black font-bold text-base flex items-center justify-center gap-2"
              >
                <Download className="w-5 h-5" />
                <span>{t.sign.installOnIphone}</span>
              </a>

              <div className="grid grid-cols-2 gap-2.5">
                <a
                  href={jobState.install.downloadUrl}
                  className="h-12 rounded-2xl bg-white/[0.08] hover:bg-white/[0.13] text-white font-semibold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
                >
                  <FileArchive className="w-4 h-4 text-[#60A5FA]" />
                  <span>{t.sign.downloadIpa}</span>
                </a>
                <button
                  type="button"
                  onClick={() => handleCopyOta(jobState.install!.itmsUrl)}
                  className="h-12 rounded-2xl bg-white/[0.08] hover:bg-white/[0.13] text-white font-semibold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
                >
                  {copiedOta ? (
                    <Check className="w-4 h-4 text-[#30D158]" />
                  ) : (
                    <Copy className="w-4 h-4 text-white/70" />
                  )}
                  <span>{copiedOta ? t.common.copied : t.common.copyOtaLink}</span>
                </button>
              </div>
            </div>

            <p className="text-xs text-white/55 leading-relaxed">{t.sign.safariTip}</p>

            <div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.06] border border-white/[0.08] text-[11px] text-white/70 tabular-nums">
                <Lock className="w-3.5 h-3.5 text-[#60A5FA]" />
                <span>
                  {t.sign.expiresIn} {remainingMinutes} {t.sign.minutes}
                </span>
              </span>
            </div>
          </div>

          {/* Wireless PC → iPhone Camera QR Install Card */}
          <div className="md:col-span-2 aura-card rounded-[28px] p-6 flex flex-col items-center justify-center text-center space-y-4">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0A84FF]/15 text-[#60A5FA] text-xs font-semibold">
              <QrCode className="w-3.5 h-3.5" />
              <span>{t.common.scanToInstallTitle}</span>
            </div>
            <div className="bg-white p-3.5 rounded-3xl shadow-2xl shadow-black/50">
              <QRCodeSVG value={jobState.install.itmsUrl} size={172} level="M" />
            </div>
            <p className="text-xs text-white/60 leading-relaxed max-w-[240px]">
              {t.common.scanToInstallDesc}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleResetJob}
          className="w-full h-12 rounded-2xl aura-card aura-card-interactive text-sm font-semibold text-white/90 active:scale-[0.98] transition"
        >
          {t.sign.signAnother}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl lg:text-3xl font-bold tracking-tight brand-gradient-text">
          {t.sign.title}
        </h1>
        <p className="text-xs lg:text-sm text-white/60 mt-1 leading-relaxed">{t.sign.subtitle}</p>
      </div>

      {/* Beginner-Friendly Interactive IPA Tutorial Banner */}
      <button
        type="button"
        onClick={onOpenTutorial}
        className="w-full text-left rounded-[22px] bg-gradient-to-r from-[#0A84FF]/16 via-[#6366F1]/14 to-[#0A84FF]/10 hover:from-[#0A84FF]/22 hover:via-[#6366F1]/20 border border-white/12 p-3.5 flex items-center justify-between gap-3 transition active:scale-[0.99]"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#0A84FF]/20 border border-[#0A84FF]/30 text-[#60A5FA] flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white">{t.tutorial.bannerTitle}</div>
            <div className="text-[11px] text-white/65 truncate">{t.tutorial.bannerSubtitle}</div>
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-white/55 shrink-0" />
      </button>

      {/* Config Notice */}
      {config && !config.configured && (
        <div className="rounded-[24px] bg-[#FF9F0A]/12 border border-[#FF9F0A]/30 backdrop-blur-xl p-3.5 text-xs text-[#FFB340] flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">{t.common.notConfiguredTitle}</div>
            <p className="text-white/75 mt-0.5 leading-relaxed">{t.common.notConfiguredDesc}</p>
          </div>
        </div>
      )}

      {/* Active Certificate Pill */}
      <div className="aura-card aura-card-interactive rounded-[26px] p-4">
        {activeCert ? (
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-[#30D158]/15 border border-[#30D158]/25 text-[#30D158] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate">{activeCert.label}</div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-white/55">
                  <span
                    className={
                      activeCert.ocspStatus === 'revoked'
                        ? 'text-[#FF6961] font-semibold'
                        : 'text-[#30D158]'
                    }
                  >
                    {activeCert.ocspStatus === 'revoked'
                      ? t.common.revoked
                      : activeCert.ocspStatus === 'good'
                        ? t.common.active
                        : t.common.ready}
                  </span>
                  {savedUdid && (
                    <>
                      <span>•</span>
                      <span className={udidMatches ? 'text-[#30D158]' : 'text-[#FFB340]'}>
                        {udidMatches ? t.sign.udidMatched : t.sign.udidMismatch}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onGoToCerts}
              className="shrink-0 px-3.5 h-9 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold active:scale-95 transition"
            >
              {t.sign.changeCert}
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#FFB340]">{t.sign.noCertTitle}</div>
              <p className="text-[11px] text-white/55 mt-0.5">{t.sign.noCertDesc}</p>
            </div>
            <button
              type="button"
              onClick={onGoToCerts}
              className="shrink-0 px-4 h-10 rounded-2xl aura-btn-primary text-xs font-semibold"
            >
              {t.sign.goToCerts}
            </button>
          </div>
        )}
      </div>

      {/* Source Selector + Drag & Drop Zone */}
      <div className="aura-card rounded-[28px] p-4 space-y-4">
        <div className="grid grid-cols-2 p-1 rounded-2xl bg-black/45 border border-white/[0.08]">
          <button
            type="button"
            onClick={() => setSourceMode('upload')}
            className={`h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all duration-200 ${
              sourceMode === 'upload'
                ? 'bg-white/15 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
                : 'text-white/55 hover:text-white/80'
            }`}
          >
            <FileArchive className="w-3.5 h-3.5" />
            <span>{t.sign.sourceLocal}</span>
          </button>
          <button
            type="button"
            onClick={() => setSourceMode('url')}
            className={`h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all duration-200 ${
              sourceMode === 'url'
                ? 'bg-white/15 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
                : 'text-white/55 hover:text-white/80'
            }`}
          >
            <LinkIcon className="w-3.5 h-3.5" />
            <span>{t.sign.sourceUrl}</span>
          </button>
        </div>

        {sourceMode === 'upload' ? (
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`cursor-pointer block rounded-[22px] border border-dashed p-6 text-center transition-all duration-200 ${
              isDragging
                ? 'border-[#0A84FF] bg-[#0A84FF]/15 scale-[1.01] shadow-[0_0_32px_rgba(10,132,255,0.25)]'
                : 'border-white/15 bg-white/[0.025] hover:border-white/30 hover:bg-white/[0.045]'
            }`}
          >
            {inspecting ? (
              <div className="flex flex-col items-center gap-2 py-3">
                <RefreshCw className="w-6 h-6 text-[#60A5FA] animate-spin" />
                <span className="text-xs text-white/75">{t.sign.inspectingIpa}</span>
              </div>
            ) : ipaFile ? (
              <div className="flex items-center gap-4 text-left">
                {previewIconUrl ? (
                  <img
                    src={previewIconUrl}
                    alt={ipaMeta?.appName || ipaFile.name}
                    className="w-15 h-15 rounded-[16px] object-cover shrink-0 shadow-xl"
                  />
                ) : (
                  <div className="w-15 h-15 rounded-[16px] bg-[#0A84FF]/20 text-[#60A5FA] flex items-center justify-center shrink-0">
                    <Package className="w-7 h-7" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-base truncate">
                    {ipaMeta?.appName || ipaFile.name}
                  </div>
                  <div className="text-xs text-white/55 font-mono truncate">
                    {ipaMeta ? `${ipaMeta.bundleId} • v${ipaMeta.bundleVersion}` : ipaFile.name}
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2 text-[11px]">
                    <span className="px-2.5 py-0.5 rounded-lg bg-white/10 font-medium">
                      {formatBytes(ipaFile.size)}
                    </span>
                    {ipaMeta && ipaMeta.plugins.length > 0 && (
                      <span className="px-2.5 py-0.5 rounded-lg bg-[#FF9F0A]/15 text-[#FFB340]">
                        {ipaMeta.plugins.length} {t.sign.pluginsFound}
                      </span>
                    )}
                    {ipaMeta?.hasWatch && (
                      <span className="px-2.5 py-0.5 rounded-lg bg-[#FF9F0A]/15 text-[#FFB340]">
                        {t.sign.watchFound}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-3 space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#0A84FF]/25 to-[#6366F1]/25 border border-white/10 text-[#60A5FA] flex items-center justify-center mx-auto">
                  <FileArchive className="w-6 h-6" />
                </div>
                <div className="text-sm font-semibold">{t.sign.pickIpa}</div>
                <div className="text-xs text-white/50">
                  {t.sign.pickIpaHint}
                  <span className="hidden lg:inline"> • {t.common.dragDropHint}</span>
                </div>
              </div>
            )}
            <input
              type="file"
              accept=".ipa,application/octet-stream"
              className="hidden"
              onChange={(e) => handlePickIpa(e.target.files?.[0] || null)}
            />
          </label>
        ) : (
          <div className="space-y-2.5">
            {previewIconUrl && customName && (
              <div className="flex items-center gap-3 p-3 rounded-2xl bg-white/[0.045] border border-white/[0.08]">
                <img
                  src={previewIconUrl}
                  alt={customName}
                  className="w-11 h-11 rounded-xl object-cover shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">{customName}</div>
                  <div className="text-[11px] text-white/50 truncate">
                    {customBundleId} {customVersion ? `• v${customVersion}` : ''}
                  </div>
                </div>
              </div>
            )}
            <input
              type="url"
              value={ipaUrl}
              onChange={(e) => setIpaUrl(e.target.value)}
              placeholder={t.sign.urlPlaceholder}
              className="w-full h-12 px-4 rounded-2xl aura-input text-xs"
            />
            <p className="text-[11px] text-white/50 px-1">{t.sign.urlHint}</p>
          </div>
        )}
      </div>

      {/* Collapsible Advanced Patching Options */}
      <div className="aura-card rounded-[28px] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="w-full px-4 h-13 flex items-center justify-between text-sm font-semibold hover:bg-white/[0.03] transition"
        >
          <span className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#60A5FA]" />
            <span>{t.sign.advancedOptions}</span>
          </span>
          {showAdvanced ? (
            <ChevronUp className="w-4 h-4 text-white/50" />
          ) : (
            <ChevronDown className="w-4 h-4 text-white/50" />
          )}
        </button>

        {showAdvanced && (
          <div className="px-4 pb-5 space-y-4 border-t border-white/[0.08] pt-4 animate-swift-in">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder={t.sign.appName}
                className="w-full h-11 px-3.5 rounded-2xl aura-input text-xs"
              />
              <input
                type="text"
                value={customBundleId}
                onChange={(e) => setCustomBundleId(e.target.value)}
                placeholder={t.sign.bundleId}
                className="w-full h-11 px-3.5 rounded-2xl aura-input text-xs font-mono"
              />
              <input
                type="text"
                value={customVersion}
                onChange={(e) => setCustomVersion(e.target.value)}
                placeholder={t.sign.bundleVersion}
                className="w-full h-11 px-3.5 rounded-2xl aura-input text-xs"
              />
              <input
                type="text"
                value={minOsVersion}
                onChange={(e) => setMinOsVersion(e.target.value)}
                placeholder={t.sign.minOsVersion}
                className="w-full h-11 px-3.5 rounded-2xl aura-input text-xs"
              />
            </div>

            {/* Custom Icon & Tweak (.dylib/.deb) */}
            <div className="grid grid-cols-2 gap-2.5">
              <label className="cursor-pointer rounded-2xl bg-black/35 hover:bg-black/50 border border-white/10 p-3 flex items-center gap-2 text-xs transition">
                <ImageIcon className="w-4 h-4 text-[#60A5FA] shrink-0" />
                <span className="truncate text-white/80">
                  {customIconFile ? customIconFile.name : t.sign.customIcon}
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  className="hidden"
                  onChange={(e) => setCustomIconFile(e.target.files?.[0] || null)}
                />
              </label>
              <label className="cursor-pointer rounded-2xl bg-black/35 hover:bg-black/50 border border-white/10 p-3 flex items-center gap-2 text-xs transition">
                <Wrench className="w-4 h-4 text-[#30D158] shrink-0" />
                <span className="truncate text-white/80">
                  {tweakFile ? tweakFile.name : t.sign.tweakFile}
                </span>
                <input
                  type="file"
                  accept=".dylib,.deb"
                  className="hidden"
                  onChange={(e) => setTweakFile(e.target.files?.[0] || null)}
                />
              </label>
            </div>

            {/* Native SwiftUI Pill Toggle Switches */}
            <div className="divide-y divide-white/[0.06] pt-1">
              <SwiftToggle
                checked={removePlugins}
                onChange={setRemovePlugins}
                label={t.sign.removePlugins}
                description={t.sign.removePluginsDesc}
              />
              <SwiftToggle
                checked={removeWatch}
                onChange={setRemoveWatch}
                label={t.sign.removeWatch}
              />
              <SwiftToggle
                checked={enableFileSharing}
                onChange={setEnableFileSharing}
                label={t.sign.enableFileSharing}
              />
              <SwiftToggle
                checked={removeSupportedDevices}
                onChange={setRemoveSupportedDevices}
                label={t.sign.removeSupportedDevices}
              />
              <SwiftToggle
                checked={fastCompression}
                onChange={setFastCompression}
                label={t.sign.fastCompression}
              />
            </div>
          </div>
        )}
      </div>

      {/* Live Progress Card */}
      {(submitting || jobState) && (
        <div className="aura-card rounded-[26px] p-4 space-y-2.5 animate-swift-in">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="flex items-center gap-2">
              {jobState?.status === 'failed' ? (
                <XCircle className="w-4 h-4 text-[#FF453A]" />
              ) : (
                <RefreshCw className="w-4 h-4 text-[#60A5FA] animate-spin" />
              )}
              <span>{jobState?.stageMessage || localStage || t.common.loading}</span>
            </span>
            <span className="font-mono text-[#60A5FA] tabular-nums">
              {jobState ? jobState.progress : localProgress}%
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                jobState?.status === 'failed'
                  ? 'bg-[#FF453A]'
                  : 'bg-gradient-to-r from-[#0A84FF] via-[#3B82F6] to-[#6366F1]'
              }`}
              style={{ width: `${jobState ? jobState.progress : localProgress}%` }}
            />
          </div>
          {jobState?.errorMessage && (
            <p className="text-xs text-[#FF6961] pt-1">{jobState.errorMessage}</p>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-2xl bg-[#FF453A]/15 border border-[#FF453A]/30 px-4 py-3 text-xs text-[#FF6961] flex items-start gap-2">
          <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Cloudflare Turnstile Bot Protection (renders automatically when site key is configured) */}
      {config?.turnstileSiteKey && (
        <TurnstileWidget
          siteKey={config.turnstileSiteKey}
          resetSignal={turnstileReset}
          onToken={setTurnstileToken}
        />
      )}

      {/* Branded Aura Primary CTA */}
      <button
        type="button"
        onClick={handleSign}
        disabled={
          submitting ||
          !activeCert ||
          Boolean(config?.turnstileSiteKey && !turnstileToken) ||
          (sourceMode === 'upload' && !ipaFile) ||
          (sourceMode === 'url' && !ipaUrl.trim())
        }
        className="w-full h-14 rounded-2xl aura-btn-primary disabled:opacity-35 font-bold text-base flex items-center justify-center gap-2"
      >
        <Sparkles className="w-5 h-5" />
        <span>{t.sign.signButton}</span>
      </button>
    </div>
  );
};

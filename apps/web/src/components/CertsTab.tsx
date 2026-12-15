import React, { useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
  Info,
} from 'lucide-react';
import type { Translations } from '../i18n/translations';
import { parseMobileProvision, validateP12AgainstProvision } from '../lib/certParser';
import { type StoredVaultCert, uint8ToBase64 } from '../lib/crypto';
import { checkCertOcspApi } from '../lib/api';

interface CertsTabProps {
  t: Translations;
  certs: StoredVaultCert[];
  activeCertId: string | null;
  savedUdid: string;
  onSelectCert: (id: string) => void;
  onAddCert: (cert: StoredVaultCert) => Promise<void>;
  onUpdateCert: (cert: StoredVaultCert) => Promise<void>;
  onDeleteCert: (id: string) => Promise<void>;
}

export const CertsTab: React.FC<CertsTabProps> = ({
  t,
  certs,
  activeCertId,
  savedUdid,
  onSelectCert,
  onAddCert,
  onUpdateCert,
  onDeleteCert,
}) => {
  const [showAdd, setShowAdd] = useState(certs.length === 0);
  const [p12File, setP12File] = useState<File | null>(null);
  const [provFile, setProvFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!p12File || !provFile) return;

    setBusy(true);
    setError(null);
    setNote(null);

    try {
      const [p12Buf, provBuf] = await Promise.all([p12File.arrayBuffer(), provFile.arrayBuffer()]);
      const p12Bytes = new Uint8Array(p12Buf);
      const provBytes = new Uint8Array(provBuf);

      const { summary, certFingerprints } = parseMobileProvision(provBytes);
      const validation = validateP12AgainstProvision(p12Bytes, password, certFingerprints);

      if (validation.status === 'wrong_password') {
        setError(t.certs.wrongPassword);
        setBusy(false);
        return;
      }
      if (validation.status === 'mismatch') {
        setError(t.certs.passwordMismatch);
        setBusy(false);
        return;
      }
      if (validation.status === 'modern_unverified') {
        setNote(t.certs.modernP12Note);
      }

      // Run privacy-preserving live Apple OCSP check (serial number only!)
      let ocspStatus: 'good' | 'revoked' | 'unknown' = 'unknown';
      let ocspRevokedAt: string | undefined;
      let ocspCheckedAt: string | undefined;

      if (summary.serialHex) {
        try {
          const ocsp = await checkCertOcspApi({
            serialHex: summary.serialHex,
            issuerCn: summary.issuerCn,
            issuerOrgUnit: summary.issuerOrgUnit,
            ocspUrl: summary.ocspUrl,
          });
          ocspStatus = ocsp.status;
          ocspRevokedAt = ocsp.revokedAt;
          ocspCheckedAt = ocsp.checkedAt;
        } catch {
          // Offline / local dev without worker running
        }
      }

      const newCert: StoredVaultCert = {
        id: crypto.randomUUID(),
        label: label.trim() || summary.teamName || summary.profileName,
        p12Base64: uint8ToBase64(p12Bytes),
        provisionBase64: uint8ToBase64(provBytes),
        password,
        summary,
        ocspStatus,
        ocspRevokedAt,
        ocspCheckedAt,
        addedAt: Date.now(),
      };

      await onAddCert(newCert);
      setP12File(null);
      setProvFile(null);
      setPassword('');
      setLabel('');
      setShowAdd(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse certificate files.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecheckOcsp = async (cert: StoredVaultCert) => {
    if (!cert.summary.serialHex) return;
    setCheckingId(cert.id);
    try {
      const ocsp = await checkCertOcspApi({
        serialHex: cert.summary.serialHex,
        issuerCn: cert.summary.issuerCn,
        issuerOrgUnit: cert.summary.issuerOrgUnit,
        ocspUrl: cert.summary.ocspUrl,
      });
      await onUpdateCert({
        ...cert,
        ocspStatus: ocsp.status,
        ocspRevokedAt: ocsp.revokedAt,
        ocspCheckedAt: ocsp.checkedAt,
      });
    } catch {
      // Ignore transient errors
    } finally {
      setCheckingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight brand-gradient-text">{t.certs.title}</h1>
          <p className="text-xs lg:text-sm text-white/60 mt-1 leading-relaxed">{t.certs.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="shrink-0 h-10 px-4 rounded-2xl aura-btn-primary text-sm font-semibold flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          <span>{t.common.add}</span>
        </button>
      </div>

      {/* Import Form */}
      {showAdd && (
        <form onSubmit={handleImport} className="aura-card rounded-[28px] p-4 space-y-3.5 animate-swift-in">
          <div className="flex items-center gap-2 text-sm font-semibold text-white/90">
            <KeyRound className="w-4 h-4 text-[#0A84FF]" />
            <span>{t.certs.addNew}</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="cursor-pointer rounded-2xl border border-dashed border-white/15 bg-white/[0.03] active:bg-white/[0.08] p-3 flex flex-col items-center justify-center text-center min-h-[86px] transition">
              <Upload className="w-5 h-5 text-[#0A84FF] mb-1.5" />
              <span className="text-xs font-medium line-clamp-1">
                {p12File ? p12File.name : t.certs.p12Label}
              </span>
              <input
                type="file"
                accept=".p12,.pfx,application/x-pkcs12"
                className="hidden"
                onChange={(e) => setP12File(e.target.files?.[0] || null)}
              />
            </label>

            <label className="cursor-pointer rounded-2xl border border-dashed border-white/15 bg-white/[0.03] active:bg-white/[0.08] p-3 flex flex-col items-center justify-center text-center min-h-[86px] transition">
              <ShieldCheck className="w-5 h-5 text-[#30D158] mb-1.5" />
              <span className="text-xs font-medium line-clamp-1">
                {provFile ? provFile.name : t.certs.provLabel}
              </span>
              <input
                type="file"
                accept=".mobileprovision"
                className="hidden"
                onChange={(e) => setProvFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t.certs.passwordPlaceholder}
              autoComplete="off"
              className="w-full h-11 px-3.5 rounded-2xl aura-input text-sm"
            />
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={t.certs.labelInput}
              className="w-full h-11 px-3.5 rounded-2xl aura-input text-sm"
            />
          </div>

          {error && (
            <div className="rounded-2xl bg-[#FF453A]/15 border border-[#FF453A]/30 px-3.5 py-2.5 text-xs text-[#FF6961] flex items-center gap-2">
              <XCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {note && (
            <div className="rounded-2xl bg-[#FF9F0A]/15 border border-[#FF9F0A]/30 px-3.5 py-2.5 text-xs text-[#FFB340] flex items-center gap-2">
              <Info className="w-4 h-4 shrink-0" />
              <span>{note}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={!p12File || !provFile || busy}
            className="w-full h-12 rounded-2xl aura-btn-primary disabled:opacity-40 font-semibold text-sm"
          >
            {busy ? t.certs.verifying : t.certs.verifyAndSave}
          </button>
        </form>
      )}

      {/* Vault List */}
      <div className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-white/45 px-1">
          {t.certs.savedCerts} ({certs.length})
        </h2>

        {certs.length === 0 ? (
          <div className="glass-card rounded-3xl p-6 text-center text-xs text-white/55">
            {t.certs.emptyVault}
          </div>
        ) : (
          certs.map((cert) => {
            const isActive = cert.id === activeCertId;
            const isExpired = new Date(cert.summary.expiresAt).getTime() < Date.now();
            const daysLeft = Math.max(
              0,
              Math.ceil((new Date(cert.summary.expiresAt).getTime() - Date.now()) / (86400 * 1000))
            );
            const udidIncluded =
              savedUdid &&
              (cert.summary.isEnterprise ||
                cert.summary.provisionedDevices.some(
                  (d) => d.toLowerCase() === savedUdid.toLowerCase()
                ));

            return (
              <div
                key={cert.id}
                className={`glass-card rounded-3xl p-4 space-y-3 transition ${
                  isActive ? 'ring-1 ring-[#0A84FF] bg-[#0A84FF]/[0.07]' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-base truncate">{cert.label}</span>
                      {isActive && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#0A84FF] text-white">
                          {t.certs.inUse}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-white/55 truncate mt-0.5">
                      {cert.summary.teamName} {cert.summary.teamId ? `(${cert.summary.teamId})` : ''}
                    </p>
                  </div>

                  {/* Status Pill */}
                  <div className="shrink-0">
                    {isExpired ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#FF453A]/20 text-[#FF6961]">
                        <XCircle className="w-3.5 h-3.5" />
                        {t.common.expired}
                      </span>
                    ) : cert.ocspStatus === 'revoked' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#FF453A]/20 text-[#FF6961]">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        {t.common.revoked}
                      </span>
                    ) : cert.ocspStatus === 'good' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#30D158]/20 text-[#30D158]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {t.common.active}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white/10 text-white/75">
                        {daysLeft} {t.common.daysLeft}
                      </span>
                    )}
                  </div>
                </div>

                {/* Meta chips */}
                <div className="flex flex-wrap gap-1.5 text-[11px] text-white/70">
                  <span className="px-2.5 py-1 rounded-xl bg-white/[0.06]">
                    {daysLeft} {t.common.daysLeft}
                  </span>
                  <span className="px-2.5 py-1 rounded-xl bg-white/[0.06]">
                    {cert.summary.isEnterprise
                      ? t.certs.enterpriseType
                      : `${cert.summary.provisionedDevices.length} ${t.certs.devicesCount}`}
                  </span>
                  {savedUdid && (
                    <span
                      className={`px-2.5 py-1 rounded-xl ${
                        udidIncluded
                          ? 'bg-[#30D158]/15 text-[#30D158]'
                          : 'bg-[#FF9F0A]/15 text-[#FFB340]'
                      }`}
                    >
                      {udidIncluded ? t.sign.udidMatched : t.sign.udidMismatch}
                    </span>
                  )}
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 pt-1">
                  {!isActive && (
                    <button
                      type="button"
                      onClick={() => onSelectCert(cert.id)}
                      className="flex-1 h-10 rounded-2xl bg-[#0A84FF]/20 text-[#409CFF] font-semibold text-xs active:scale-95 transition"
                    >
                      {t.certs.useCert}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRecheckOcsp(cert)}
                    disabled={checkingId === cert.id}
                    className="flex-1 h-10 rounded-2xl bg-white/[0.07] text-white/85 font-medium text-xs flex items-center justify-center gap-1.5 active:scale-95 transition"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${checkingId === cert.id ? 'animate-spin' : ''}`} />
                    <span>{t.certs.checkOcspNow}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteCert(cert.id)}
                    aria-label={t.common.delete}
                    className="h-10 w-10 rounded-2xl bg-[#FF453A]/15 text-[#FF6961] flex items-center justify-center active:scale-95 transition"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* BYOC Guide Card */}
      <div className="glass-card rounded-3xl p-4 space-y-2 text-xs text-white/65 leading-relaxed">
        <div className="font-semibold text-white/90 flex items-center gap-1.5">
          <Info className="w-4 h-4 text-[#0A84FF]" />
          <span>{t.certs.byocGuideTitle}</span>
        </div>
        <p>{t.certs.byocGuide1}</p>
        <p>{t.certs.byocGuide2}</p>
        <p>{t.certs.byocGuide3}</p>
      </div>
    </div>
  );
};

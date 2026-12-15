import React, { useState } from 'react';
import { Check, CheckCircle2, Copy, Download, ShieldAlert, Smartphone } from 'lucide-react';
import type { Translations } from '../i18n/translations';
import type { StoredVaultCert } from '../lib/crypto';

interface UdidTabProps {
  t: Translations;
  savedUdid: string;
  deviceProduct: string;
  deviceIos: string;
  activeCert: StoredVaultCert | null;
  onSaveUdid: (udid: string) => void;
}

export const UdidTab: React.FC<UdidTabProps> = ({
  t,
  savedUdid,
  deviceProduct,
  deviceIos,
  activeCert,
  onSaveUdid,
}) => {
  const [manualInput, setManualInput] = useState(savedUdid);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!savedUdid) return;
    await navigator.clipboard.writeText(savedUdid);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleManualSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualInput.trim();
    if (trimmed) onSaveUdid(trimmed);
  };

  const isCompatible =
    savedUdid &&
    activeCert &&
    (activeCert.summary.isEnterprise ||
      activeCert.summary.provisionedDevices.some(
        (d) => d.toLowerCase() === savedUdid.toLowerCase()
      ));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl lg:text-3xl font-bold tracking-tight brand-gradient-text">{t.udid.title}</h1>
        <p className="text-xs lg:text-sm text-white/60 mt-1 leading-relaxed">{t.udid.subtitle}</p>
      </div>

      {/* One-Tap Safari Profile Download */}
      <div className="aura-card rounded-[28px] p-5 space-y-4">
        <a
          href="/api/udid/profile"
          className="w-full h-13 rounded-2xl aura-btn-primary font-semibold text-sm flex items-center justify-center gap-2"
        >
          <Download className="w-4 h-4" />
          <span>{t.udid.findButton}</span>
        </a>
        <p className="text-[11px] text-center text-white/50">{t.udid.openInSafari}</p>

        {/* Detected UDID Card */}
        {savedUdid && (
          <div className="rounded-2xl bg-black/45 border border-white/10 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white/70 flex items-center gap-1.5">
                <Smartphone className="w-4 h-4 text-[#0A84FF]" />
                {t.udid.detectedDevice}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="px-2.5 py-1 rounded-xl bg-white/10 text-xs font-medium flex items-center gap-1 active:scale-95 transition"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#30D158]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? t.common.copied : t.common.copy}</span>
              </button>
            </div>

            <div className="font-mono text-xs break-all bg-white/[0.04] rounded-xl px-3 py-2 text-[#409CFF] select-all">
              {savedUdid}
            </div>

            {(deviceProduct || deviceIos) && (
              <div className="flex gap-2 text-[11px] text-white/60">
                {deviceProduct && (
                  <span className="px-2 py-0.5 rounded-lg bg-white/[0.06]">
                    {t.udid.model}: {deviceProduct}
                  </span>
                )}
                {deviceIos && (
                  <span className="px-2 py-0.5 rounded-lg bg-white/[0.06]">
                    {t.udid.iosVersion}: {deviceIos}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Manual UDID Entry */}
        <form onSubmit={handleManualSave} className="flex gap-2">
          <input
            type="text"
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            placeholder={t.udid.manualPlaceholder}
            className="flex-1 h-11 px-3.5 rounded-2xl aura-input text-xs font-mono"
          />
          <button
            type="submit"
            className="h-11 px-4 rounded-2xl bg-white/10 text-xs font-semibold active:scale-95 transition"
          >
            {t.udid.saveManual}
          </button>
        </form>
      </div>

      {/* Certificate Compatibility Status */}
      <div className="glass-card rounded-3xl p-4 space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-white/50">
          {t.udid.compatTitle}
        </h2>
        {!activeCert ? (
          <p className="text-xs text-white/60">{t.udid.compatNoCert}</p>
        ) : !savedUdid ? (
          <p className="text-xs text-white/60">{t.udid.subtitle}</p>
        ) : isCompatible ? (
          <div className="flex items-start gap-2 text-xs text-[#30D158]">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{t.udid.compatYes}</span>
          </div>
        ) : (
          <div className="flex items-start gap-2 text-xs text-[#FFB340]">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{t.udid.compatNo}</span>
          </div>
        )}
      </div>

      {/* Steps */}
      <div className="glass-card rounded-3xl p-4 space-y-2 text-xs text-white/65 leading-relaxed">
        <div className="font-semibold text-white/90">{t.udid.howItWorks}</div>
        <p>{t.udid.step1}</p>
        <p>{t.udid.step2}</p>
        <p>{t.udid.step3}</p>
      </div>
    </div>
  );
};

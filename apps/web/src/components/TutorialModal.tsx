import React, { useEffect } from 'react';
import {
  BookOpen,
  Download,
  FileArchive,
  KeyRound,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { Translations } from '../i18n/translations';

interface TutorialModalProps {
  open: boolean;
  t: Translations;
  onClose: () => void;
  onGoToCerts: () => void;
}

export const TutorialModal: React.FC<TutorialModalProps> = ({
  open,
  t,
  onClose,
  onGoToCerts,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const steps = [
    {
      icon: <KeyRound className="w-4 h-4 text-[#60A5FA]" />,
      accent: 'bg-[#0A84FF]/15 border-[#0A84FF]/25',
      title: t.tutorial.step1Title,
      desc: t.tutorial.step1Desc,
    },
    {
      icon: <FileArchive className="w-4 h-4 text-[#A78BFA]" />,
      accent: 'bg-[#6366F1]/15 border-[#6366F1]/25',
      title: t.tutorial.step2Title,
      desc: t.tutorial.step2Desc,
    },
    {
      icon: <Download className="w-4 h-4 text-[#30D158]" />,
      accent: 'bg-[#30D158]/15 border-[#30D158]/25',
      title: t.tutorial.step3Title,
      desc: t.tutorial.step3Desc,
    },
    {
      icon: <ShieldCheck className="w-4 h-4 text-[#FFB340]" />,
      accent: 'bg-[#FF9F0A]/15 border-[#FF9F0A]/25',
      title: t.tutorial.step4Title,
      desc: t.tutorial.step4Desc,
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.tutorial.modalTitle}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-[540px] max-h-[90dvh] overflow-y-auto no-scrollbar rounded-t-[30px] sm:rounded-[30px] aura-sidebar p-5 sm:p-6 space-y-4 animate-swift-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#0A84FF]/30 to-[#6366F1]/30 border border-white/15 flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5 text-[#60A5FA]" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight brand-gradient-text">
                {t.tutorial.modalTitle}
              </h2>
              <p className="text-xs text-white/55">{t.tutorial.modalSubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-white/75 active:scale-95 transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Plain-language explainer */}
        <div className="rounded-2xl bg-gradient-to-r from-[#0A84FF]/14 to-[#6366F1]/14 border border-white/12 p-3.5 space-y-1">
          <div className="text-xs font-semibold text-white flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#60A5FA]" />
            <span>{t.tutorial.whatIsIpaTitle}</span>
          </div>
          <p className="text-xs text-white/75 leading-relaxed">{t.tutorial.whatIsIpaDesc}</p>
        </div>

        {/* 4 Steps */}
        <div className="space-y-2.5">
          {steps.map((s) => (
            <div
              key={s.title}
              className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-3.5 flex items-start gap-3"
            >
              <div
                className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${s.accent}`}
              >
                {s.icon}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white/95">{s.title}</div>
                <p className="text-xs text-white/60 leading-relaxed mt-0.5">{s.desc}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 safe-pb">
          <button
            type="button"
            onClick={() => {
              onClose();
              onGoToCerts();
            }}
            className="h-11 rounded-2xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white active:scale-[0.98] transition"
          >
            {t.tutorial.openCertsCta}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-2xl aura-btn-primary text-xs font-bold text-white"
          >
            {t.tutorial.gotIt}
          </button>
        </div>
      </div>
    </div>
  );
};

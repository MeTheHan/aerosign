import React from 'react';

interface SwiftToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
}

/**
 * Native iOS / macOS SwiftUI-style pill toggle switch.
 */
export const SwiftToggle: React.FC<SwiftToggleProps> = ({
  checked,
  onChange,
  label,
  description,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full flex items-center justify-between gap-3 py-1.5 text-left group"
    >
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-white/90 group-hover:text-white transition">
          {label}
        </div>
        {description && (
          <div className="text-[11px] text-white/45 leading-snug mt-0.5">{description}</div>
        )}
      </div>

      <span
        className={`relative inline-flex h-[28px] w-[48px] shrink-0 items-center rounded-full p-[2px] transition-colors duration-300 ${
          checked
            ? 'bg-[#30D158] shadow-[inset_0_1px_2px_rgba(0,0,0,0.2),0_0_14px_rgba(48,209,88,0.35)]'
            : 'bg-white/15 shadow-[inset_0_1px_2px_rgba(0,0,0,0.4)]'
        }`}
      >
        <span
          className={`inline-block h-[24px] w-[24px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.35)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            checked ? 'translate-x-[20px]' : 'translate-x-0'
          }`}
        />
      </span>
    </button>
  );
};

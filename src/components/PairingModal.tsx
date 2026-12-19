import React, { useEffect, useState } from 'react';
import { Check, Copy, Link2, Monitor, X } from 'lucide-react';

interface PairingModalProps {
  mode: 'host' | 'join';
  roomId: string | null;
  connectionState: 'disconnected' | 'connecting' | 'connected';
  displayCount: number;
  errorMessage: string | null;
  onClose: () => void;
  onJoinSubmit: (code: string) => Promise<boolean>;
  onDisconnect: () => void;
}

export const PairingModal: React.FC<PairingModalProps> = ({
  mode,
  roomId,
  connectionState,
  displayCount,
  errorMessage,
  onClose,
  onJoinSubmit,
  onDisconnect,
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedField, setCopiedField] = useState<'code' | 'link' | null>(null);

  useEffect(() => {
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  const displayUrl = roomId
    ? `${window.location.origin}/?room=${roomId}&mode=display`
    : '';

  const formattedCode = roomId ? `${roomId.slice(0, 3)} ${roomId.slice(3)}` : '------';

  const handleCopy = async (value: string, field: 'code' | 'link') => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  const handleJoinFormSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    const ok = await onJoinSubmit(codeInput);
    setIsSubmitting(false);
    if (ok) {
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pairing-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-lg border border-[#262423] bg-[#0f0e0e] p-6 text-[#e5e5e5] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Monitor className="h-5 w-5 text-[#ff2917]" aria-hidden="true" />
            <h2 id="pairing-dialog-title" className="text-base font-medium text-[#f5f5f5]">
              {mode === 'host' ? 'Connect Second Display' : 'Open Display Mode'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded p-1 text-[#8a8a8a] transition-colors hover:bg-[#1c1b1a] hover:text-[#f5f5f5] focus-visible:outline-2 focus-visible:outline-[#ff2917]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {mode === 'host' ? (
          <div className="mt-5 space-y-5">
            <p className="text-sm leading-relaxed text-[#a3a3a3]">
              Open this site on your second device and enter the pairing code, or open the direct display link below. Use this device to control the timer.
            </p>

            <div className="rounded-md border border-[#22201f] bg-[#080808] p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-[#8a8a8a]">Pairing Code</div>
                  <div className="mt-1 font-mono text-3xl font-semibold tracking-widest text-[#ff2917] tabular-nums">
                    {formattedCode}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => roomId && handleCopy(roomId, 'code')}
                  disabled={!roomId}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-[#2b2928] bg-[#161514] px-3 py-2 text-xs font-medium text-[#e5e5e5] transition-colors hover:border-[#3d3a38] hover:bg-[#1e1d1c] disabled:opacity-50"
                >
                  {copiedField === 'code' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#ff2917]" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Code</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs text-[#8a8a8a]">Direct Display Link</div>
              <div className="flex items-center gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-2 rounded border border-[#22201f] bg-[#080808] px-3 py-2 text-xs text-[#b5b5b5]">
                  <Link2 className="h-3.5 w-3.5 shrink-0 text-[#787878]" />
                  <span className="truncate font-mono">{displayUrl || 'Generating link...'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(displayUrl, 'link')}
                  disabled={!displayUrl}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-[#2b2928] bg-[#161514] px-3 py-2 text-xs font-medium text-[#e5e5e5] transition-colors hover:border-[#3d3a38] hover:bg-[#1e1d1c] disabled:opacity-50"
                >
                  {copiedField === 'link' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#ff2917]" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Link</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {errorMessage && (
              <p className="text-xs text-[#ff5a4f]" role="alert">
                {errorMessage}
              </p>
            )}

            <div className="flex items-center justify-between border-t border-[#1e1d1c] pt-4">
              <span className="text-xs text-[#9a9a9a]">
                {connectionState === 'connecting'
                  ? 'Connecting...'
                  : displayCount > 0
                    ? `${displayCount} display ${displayCount === 1 ? 'device' : 'devices'} connected`
                    : 'Waiting for display device'}
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onDisconnect();
                    onClose();
                  }}
                  className="whitespace-nowrap shrink-0 rounded px-3 py-2 text-xs font-medium text-[#a3a3a3] transition-colors hover:bg-[#1a1918] hover:text-[#f5f5f5]"
                >
                  Disconnect
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="whitespace-nowrap shrink-0 rounded bg-[#ff2917] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#e51f0e]"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={handleJoinFormSubmit} className="mt-5 space-y-5">
            <p className="text-sm leading-relaxed text-[#a3a3a3]">
              Enter the 6-digit pairing code shown on your controller device to mirror the timer display here.
            </p>

            <div className="space-y-2">
              <label htmlFor="pairing-code-input" className="block text-xs text-[#8a8a8a]">
                6-Digit Pairing Code
              </label>
              <input
                id="pairing-code-input"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                autoFocus
                maxLength={7}
                placeholder="000000"
                value={codeInput}
                onChange={(e) => {
                  const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 6);
                  setCodeInput(digitsOnly);
                }}
                className="w-full rounded-md border border-[#2b2928] bg-[#080808] px-4 py-3 text-center font-mono text-2xl tracking-[0.25em] text-[#ff2917] placeholder-[#332220] tabular-nums focus:border-[#ff2917] focus:outline-none"
              />
            </div>

            {errorMessage && (
              <p className="text-xs text-[#ff5a4f]" role="alert">
                {errorMessage}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 border-t border-[#1e1d1c] pt-4">
              <button
                type="button"
                onClick={onClose}
                className="whitespace-nowrap shrink-0 rounded px-3 py-2 text-xs font-medium text-[#a3a3a3] transition-colors hover:bg-[#1a1918] hover:text-[#f5f5f5]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || codeInput.length !== 6}
                className="whitespace-nowrap shrink-0 rounded bg-[#ff2917] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#e51f0e] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isSubmitting ? 'Connecting...' : 'Connect Display'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

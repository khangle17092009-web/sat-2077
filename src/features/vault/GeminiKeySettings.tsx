import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Image as ImageIcon,
  KeyRound,
  Save,
  Sparkles,
  Trash2,
  Wifi,
} from 'lucide-react';
import { CyberPanel } from '../../components/ui/CyberPanel';
import { CyberButton } from '../../components/ui/CyberButton';
import { useApp } from '../../store/AppContext';
import { sfx } from '../../lib/sfx';
import {
  clearStoredGeminiKey,
  getEffectiveGeminiKey,
  getGeminiImageMode,
  getStoredGeminiKey,
  isUsingEnvGeminiKey,
  setGeminiImageMode,
  setStoredGeminiKey,
  testGeminiConnection,
  type GeminiConnectionResult,
  type GeminiImageMode,
} from '../../lib/gemini';

export function GeminiKeySettings() {
  const { pushToast } = useApp();
  const [keyInput, setKeyInput] = useState<string>(() => getStoredGeminiKey());
  const [storedKeyPresent, setStoredKeyPresent] = useState<boolean>(() =>
    Boolean(getStoredGeminiKey())
  );
  const [envFallbackActive, setEnvFallbackActive] = useState<boolean>(() =>
    isUsingEnvGeminiKey()
  );
  const [showKey, setShowKey] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<GeminiConnectionResult | null>(null);
  const [imageMode, setImageMode] = useState<GeminiImageMode>(() => getGeminiImageMode());

  const refreshStatusFlags = () => {
    setStoredKeyPresent(Boolean(getStoredGeminiKey()));
    setEnvFallbackActive(isUsingEnvGeminiKey());
  };

  const handleSelectImageMode = (nextMode: GeminiImageMode) => {
    setGeminiImageMode(nextMode);
    setImageMode(nextMode);
    sfx.click();
    if (nextMode === 'GEMINI') {
      pushToast(
        'AI IMAGE ENGINE SELECTED',
        storedKeyPresent || envFallbackActive
          ? 'Study terms will generate custom Gemini AI illustrations (with keyless fallback).'
          : 'Save a Gemini API key above to generate AI illustrations (auto-falls back to keyless until saved).',
        'cyan'
      );
    } else {
      pushToast(
        'KEYLESS IMAGE ENGINE SELECTED',
        'Illustrations use free Wikimedia & procedural artwork (zero Gemini image quota).',
        'cyan'
      );
    }
  };

  const handleSaveKey = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = keyInput.trim();
    if (!trimmed) {
      sfx.error();
      setValidationError('Enter a valid Gemini API key before saving.');
      setTestResult(null);
      return;
    }

    setStoredGeminiKey(trimmed);
    setKeyInput(trimmed);
    setValidationError(null);
    setTestResult(null);
    refreshStatusFlags();
    sfx.lockIn();
    pushToast(
      'GEMINI KEY SAVED',
      'Stored locally in browser storage (excluded from cloud backups).',
      'green'
    );
  };

  const handleTestConnection = async () => {
    const candidate = keyInput.trim() || getEffectiveGeminiKey();
    if (!candidate) {
      sfx.error();
      setValidationError('Enter or save a Gemini API key to test the connection.');
      setTestResult(null);
      return;
    }

    setValidationError(null);
    setTestResult(null);
    setIsTesting(true);
    sfx.click();

    const result = await testGeminiConnection(candidate);
    setIsTesting(false);
    setTestResult(result);

    if (result.ok) {
      sfx.correct();
      pushToast('GEMINI UPLINK READY', result.message, 'green');
    } else {
      sfx.error();
      pushToast('GEMINI TEST FAILED', result.message, 'crimson');
    }
  };

  const handleClearKey = () => {
    clearStoredGeminiKey();
    setKeyInput('');
    setValidationError(null);
    setTestResult(null);
    refreshStatusFlags();
    sfx.click();
    pushToast('GEMINI KEY CLEARED', 'Removed personal Gemini API key from local storage.', 'cyan');
  };

  const statusBadge = storedKeyPresent ? (
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#00FF9F]/45 bg-[#00FF9F]/12 px-2.5 py-1 font-mono text-[11px] font-bold text-[#00FF9F]">
      <CheckCircle2 className="h-3.5 w-3.5" /> LOCAL KEY ACTIVE
    </span>
  ) : envFallbackActive ? (
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#00F0FF]/45 bg-[#00F0FF]/12 px-2.5 py-1 font-mono text-[11px] font-bold text-[#00F0FF]">
      <Sparkles className="h-3.5 w-3.5" /> ENV FALLBACK ACTIVE
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#00F0FF]/45 bg-[#00F0FF]/12 px-2.5 py-1 font-mono text-[11px] font-bold text-[#00F0FF]">
      <Sparkles className="h-3.5 w-3.5" /> KEYLESS MODE ACTIVE
    </span>
  );

  return (
    <CyberPanel
      accent="yellow"
      title="GEMINI AI // NEURAL KEY"
      subtitle="Optional Gemini Key for Context-Aware Text & AI Illustrations (Keyless Default)"
      rightSlot={statusBadge}
    >
      <form onSubmit={handleSaveKey} className="space-y-4 p-4 sm:p-5">
        <div className="spatial-subcard rounded-xl p-3.5 text-xs leading-relaxed text-[#CBD5E1]">
          Study term auto-enrichment (plain English explanations, simpler English synonyms, and
          Vietnamese meanings) and visual illustrations work out-of-the-box with{' '}
          <strong className="text-[#00F0FF]">zero API key</strong> (keyless dictionary lookup +
          Wikimedia/procedural artwork stored in IndexedDB). Adding a Gemini key in{' '}
          <code className="font-mono text-[#00F0FF]">localStorage</code> unlocks context-aware AI
          text definitions and optional <strong className="text-[#FCEE09]">Gemini AI Image</strong>{' '}
          generation (with automatic keyless fallback on rate limit or error).
        </div>

        <div className="space-y-2">
          <label
            htmlFor="gemini-api-key-input"
            className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[#E2E8F0]"
          >
            <KeyRound className="h-3.5 w-3.5 text-[#FCEE09]" />
            PERSONAL GEMINI API KEY
          </label>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <input
                id="gemini-api-key-input"
                type={showKey ? 'text' : 'password'}
                value={keyInput}
                onChange={(e) => {
                  setKeyInput(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder={
                  envFallbackActive
                    ? 'Using VITE_GEMINI_API_KEY fallback (or paste personal key...)'
                    : 'Paste your Google AI Studio Gemini key (AIza...)'
                }
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                disabled={isTesting}
                className="min-h-[44px] w-full flex-1 rounded-xl border border-white/15 bg-[#05060C]/45 px-3 font-mono text-base text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] disabled:opacity-60 sm:text-sm"
              />

              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                aria-label={showKey ? 'Hide API key' : 'Show API key'}
                title={showKey ? 'Hide API key' : 'Show API key'}
                className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-[#CBD5E1] transition-colors hover:border-[#00F0FF]/55 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <CyberButton
                type="submit"
                variant="primary"
                size="md"
                disabled={isTesting}
                className="min-h-[44px] flex-1 sm:flex-initial"
              >
                <Save className="h-4 w-4" /> SAVE KEY
              </CyberButton>

              <CyberButton
                type="button"
                variant="cyan"
                size="md"
                disabled={isTesting}
                onClick={() => void handleTestConnection()}
                className="min-h-[44px] flex-1 sm:flex-initial"
              >
                <Wifi className="h-4 w-4" /> {isTesting ? 'TESTING...' : 'TEST CONNECTION'}
              </CyberButton>

              <CyberButton
                type="button"
                variant="ghost"
                size="md"
                disabled={isTesting || (!storedKeyPresent && keyInput.trim().length === 0)}
                onClick={handleClearKey}
                className="min-h-[44px] flex-1 sm:flex-initial"
              >
                <Trash2 className="h-4 w-4" /> CLEAR KEY
              </CyberButton>
            </div>
          </div>
        </div>

        {/* Illustration Engine Selector */}
        <div className="space-y-2 border-t border-white/10 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[#E2E8F0]">
              <ImageIcon className="h-3.5 w-3.5 text-[#00F0FF]" />
              ILLUSTRATION ENGINE
            </span>
            <span className="font-mono text-[11px] text-[#94A3B8]">
              {imageMode === 'GEMINI'
                ? 'Active: Gemini AI Image (auto-keyless fallback)'
                : 'Active: Keyless Wikimedia / Procedural'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              data-testid="image-mode-keyless"
              aria-pressed={imageMode === 'KEYLESS'}
              onClick={() => handleSelectImageMode('KEYLESS')}
              className={`touch-manipulation flex min-h-[44px] cursor-pointer flex-col items-start justify-center rounded-xl border px-3.5 py-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                imageMode === 'KEYLESS'
                  ? 'border-[#00F0FF]/70 bg-[#00F0FF]/14 text-[#F8FAFC]'
                  : 'border-white/12 bg-white/[0.04] text-[#CBD5E1] hover:border-white/30'
              }`}
            >
              <span className="font-mono text-xs font-bold text-[#00F0FF]">KEYLESS (FREE)</span>
              <span className="text-[11px] text-[#CBD5E1]">
                Wikimedia + procedural artwork • 0 API quota
              </span>
            </button>

            <button
              type="button"
              data-testid="image-mode-gemini"
              aria-pressed={imageMode === 'GEMINI'}
              onClick={() => handleSelectImageMode('GEMINI')}
              className={`touch-manipulation flex min-h-[44px] cursor-pointer flex-col items-start justify-center rounded-xl border px-3.5 py-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FCEE09] ${
                imageMode === 'GEMINI'
                  ? 'border-[#FCEE09]/75 bg-[#FCEE09]/14 text-[#F8FAFC]'
                  : 'border-white/12 bg-white/[0.04] text-[#CBD5E1] hover:border-white/30'
              }`}
            >
              <span className="font-mono text-xs font-bold text-[#FCEE09]">
                GEMINI AI IMAGE (API KEY)
              </span>
              <span className="text-[11px] text-[#CBD5E1]">
                AI illustrations via Gemini key • Auto-keyless fallback
              </span>
            </button>
          </div>

          {imageMode === 'GEMINI' && !storedKeyPresent && !envFallbackActive && (
            <div className="rounded-xl border border-[#FCEE09]/40 bg-[#FCEE09]/10 px-3 py-2 text-[11px] text-[#FEF08A]">
              No Gemini key saved yet — paste and click <strong>SAVE KEY</strong> above to enable AI
              image generation (keyless fallback runs automatically until a key is saved).
            </div>
          )}
        </div>

        {validationError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#FF003C]/45 bg-[#FF003C]/12 p-3 text-xs text-[#FFE4EC]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF6B8B]" />
            <span>{validationError}</span>
          </div>
        )}

        {testResult && (
          <div
            role={testResult.ok ? 'status' : 'alert'}
            aria-live="polite"
            className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
              testResult.ok
                ? 'border-[#00FF9F]/45 bg-[#00FF9F]/10 text-[#E2E8F0]'
                : 'border-[#FF003C]/45 bg-[#FF003C]/12 text-[#FFE4EC]'
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#00FF9F]" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF6B8B]" />
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="font-semibold">{testResult.message}</div>
              {testResult.ok && (testResult.textModel || testResult.imageModel) && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-[#CBD5E1]">
                  {testResult.textModel && (
                    <span>
                      Text model: <strong className="text-[#00F0FF]">{testResult.textModel}</strong>
                    </span>
                  )}
                  {testResult.imageModel && (
                    <span>
                      Image model: <strong className="text-[#FCEE09]">{testResult.imageModel}</strong>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </form>
    </CyberPanel>
  );
}

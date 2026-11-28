import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Image as ImageIcon,
  Link2,
  RotateCcw,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useApp } from '../../store/AppContext';
import { CyberPanel } from '../../components/ui/CyberPanel';
import { CyberButton } from '../../components/ui/CyberButton';

const MAX_WALLPAPER_BYTES = 25 * 1024 * 1024; // 25 MB
const URL_PREFLIGHT_TIMEOUT_MS = 12_000;
const ALLOWED_WALLPAPER_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/avif',
]);
const ALLOWED_EXTENSION_RE = /\.(png|jpe?g|webp|avif)$/i;
const DATA_IMAGE_URI_RE = /^data:image\/(png|jpe?g|webp|avif|gif|svg\+xml)[;,]/i;

function validateWallpaperUrl(
  rawUrl: string
): { ok: true; url: string } | { ok: false; error: string } {
  const cleanUrl = rawUrl.trim();
  if (!cleanUrl) {
    return { ok: false, error: 'Paste an https://, http://, or data:image/ URL first.' };
  }
  try {
    const parsed = new URL(cleanUrl);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return { ok: true, url: cleanUrl };
    }
    if (parsed.protocol === 'data:' && DATA_IMAGE_URI_RE.test(cleanUrl)) {
      return { ok: true, url: cleanUrl };
    }
    return {
      ok: false,
      error: 'Unsupported URL scheme. Use https://, http://, or a valid data:image/ URI.',
    };
  } catch {
    return { ok: false, error: 'Invalid URL syntax. Check the address and try again.' };
  }
}

function ProceduralNightCityPreview({ fxEnabled }: { fxEnabled: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="relative h-full w-full overflow-hidden bg-gradient-to-b from-[#03040A] via-[#0B0D20] to-[#1A0B24]"
    >
      {/* Horizon neon atmosphere */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-[radial-gradient(ellipse_at_28%_88%,rgba(255,42,133,0.34),transparent_60%),radial-gradient(ellipse_at_76%_82%,rgba(0,240,255,0.28),transparent_58%)]" />

      {/* Layered Night City Megabuildings & Hologram Signage */}
      <svg
        viewBox="0 0 640 360"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full"
      >
        {/* Distant skyline */}
        <g fill="#0A0E1D" opacity="0.88">
          <rect x="18" y="130" width="54" height="230" />
          <rect x="82" y="92" width="66" height="268" />
          <rect x="164" y="142" width="48" height="218" />
          <rect x="228" y="72" width="76" height="288" />
          <rect x="322" y="114" width="60" height="246" />
          <rect x="402" y="64" width="84" height="296" />
          <rect x="504" y="124" width="56" height="236" />
          <rect x="572" y="98" width="54" height="262" />
        </g>

        {/* Foreground Megabuildings */}
        <g fill="#060812">
          <rect x="0" y="168" width="86" height="192" />
          <rect x="116" y="116" width="88" height="244" />
          <rect x="262" y="140" width="98" height="220" />
          <rect x="436" y="108" width="96" height="252" />
          <rect x="556" y="152" width="84" height="208" />
        </g>

        {/* Lit cyan / yellow / magenta windows */}
        <g opacity="0.9">
          <rect x="134" y="136" width="10" height="4" fill="#00F0FF" />
          <rect x="150" y="136" width="16" height="4" fill="#00F0FF" />
          <rect x="134" y="152" width="24" height="4" fill="#FCEE09" />
          <rect x="168" y="168" width="14" height="4" fill="#FF2A85" />
          <rect x="282" y="164" width="18" height="4" fill="#00F0FF" />
          <rect x="310" y="178" width="22" height="4" fill="#FCEE09" />
          <rect x="454" y="130" width="20" height="5" fill="#FF2A85" />
          <rect x="486" y="148" width="18" height="4" fill="#00F0FF" />
          <rect x="454" y="170" width="28" height="4" fill="#FCEE09" />
          <rect x="26" y="192" width="22" height="4" fill="#00F0FF" />
          <rect x="576" y="182" width="18" height="4" fill="#FF2A85" />
        </g>

        {/* Hologram billboards */}
        <rect
          x="194"
          y="150"
          width="54"
          height="22"
          rx="3"
          fill="#FF2A85"
          fillOpacity="0.22"
          stroke="#FF2A85"
          strokeWidth="1.5"
        />
        <rect
          x="372"
          y="126"
          width="56"
          height="20"
          rx="3"
          fill="#00F0FF"
          fillOpacity="0.18"
          stroke="#00F0FF"
          strokeWidth="1.5"
        />
        <rect
          x="460"
          y="206"
          width="48"
          height="16"
          rx="2"
          fill="#FCEE09"
          fillOpacity="0.18"
          stroke="#FCEE09"
          strokeWidth="1.2"
        />

        {/* Flying AV light trails */}
        <line x1="70" y1="88" x2="148" y2="88" stroke="#00F0FF" strokeWidth="2" strokeLinecap="round" opacity="0.85" />
        <circle cx="150" cy="88" r="2.5" fill="#FFFFFF" />
        <line x1="484" y1="74" x2="562" y2="74" stroke="#FF2A85" strokeWidth="2" strokeLinecap="round" opacity="0.85" />
        <circle cx="482" cy="74" r="2.5" fill="#FCEE09" />

        {/* Subtle neon rain streaks when FX ON */}
        {fxEnabled && (
          <g stroke="#00F0FF" strokeOpacity="0.28" strokeWidth="1">
            <line x1="92" y1="24" x2="86" y2="62" />
            <line x1="210" y1="48" x2="204" y2="88" />
            <line x1="340" y1="18" x2="334" y2="56" />
            <line x1="496" y1="36" x2="490" y2="74" />
            <line x1="590" y1="62" x2="584" y2="96" />
          </g>
        )}
      </svg>

      {/* Bottom horizon mist */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[#03040A]/90 to-transparent" />
    </div>
  );
}

export function WallpaperSettings() {
  const {
    state,
    wallpaperObjectUrl,
    wallpaperHydrationStatus,
    setWallpaperUrl,
    setWallpaperFile,
    resetWallpaper,
  } = useApp();

  const wallpaper = state.profile.wallpaper ?? { mode: 'PROCEDURAL' as const };
  const mode = wallpaper.mode;
  const fxEnabled = !state.profile.reducedFx;

  const [urlInput, setUrlInput] = useState<string>(
    mode === 'CUSTOM_URL' ? wallpaper.customUrl ?? '' : ''
  );
  const [isVerifyingUrl, setIsVerifyingUrl] = useState(false);
  const [isSavingFile, setIsSavingFile] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [previewImgError, setPreviewImgError] = useState(false);
  const [imgDimensions, setImgDimensions] = useState<{ width: number; height: number } | null>(null);

  const probeIdRef = useRef(0);
  const timeoutRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (mode === 'CUSTOM_URL') {
      setUrlInput(wallpaper.customUrl ?? '');
    } else if (mode === 'PROCEDURAL') {
      setUrlInput('');
    }
    setPreviewImgError(false);
    setImgDimensions(null);
  }, [mode, wallpaper.customUrl, wallpaperObjectUrl]);

  useEffect(() => {
    return () => {
      probeIdRef.current += 1;
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    };
  }, []);

  const clearActiveTimeout = () => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  };

  const activeModeLabel =
    mode === 'CUSTOM_URL'
      ? 'Custom 4K URL'
      : mode === 'CUSTOM_FILE'
      ? 'Local 4K File'
      : 'Procedural Night City';

  const previewSrc =
    mode === 'CUSTOM_URL'
      ? wallpaper.customUrl ?? null
      : mode === 'CUSTOM_FILE'
      ? wallpaperObjectUrl
      : null;

  const isBusy = isVerifyingUrl || isSavingFile || isResetting;

  const handleApplyUrl = (e: React.FormEvent) => {
    e.preventDefault();
    setUrlError(null);
    setFileError(null);
    setStatusMessage(null);

    const validation = validateWallpaperUrl(urlInput);
    if (!validation.ok) {
      setUrlError(validation.error);
      return;
    }

    const cleanUrl = validation.url;
    const probeId = ++probeIdRef.current;
    clearActiveTimeout();
    setIsVerifyingUrl(true);

    // Preflight WITHOUT crossOrigin so non-CORS image servers load consistently with NightCityBackdrop
    const probe = new Image();

    timeoutRef.current = window.setTimeout(() => {
      if (probeIdRef.current !== probeId) return;
      probeIdRef.current += 1;
      probe.onload = null;
      probe.onerror = null;
      probe.src = '';
      setIsVerifyingUrl(false);
      setUrlError('Timed out after 12s loading that image URL. Active backdrop was not changed.');
    }, URL_PREFLIGHT_TIMEOUT_MS);

    probe.onload = () => {
      if (probeIdRef.current !== probeId) return;
      clearActiveTimeout();
      if (probe.naturalWidth <= 0) {
        setIsVerifyingUrl(false);
        setUrlError('URL loaded without valid image dimensions. Active backdrop was not changed.');
        return;
      }
      setIsVerifyingUrl(false);
      setPreviewImgError(false);
      setImgDimensions({ width: probe.naturalWidth, height: probe.naturalHeight });
      setWallpaperUrl(cleanUrl);
      setStatusMessage(
        `Applied custom backdrop (${probe.naturalWidth}×${probe.naturalHeight}).`
      );
    };

    probe.onerror = () => {
      if (probeIdRef.current !== probeId) return;
      clearActiveTimeout();
      setIsVerifyingUrl(false);
      setUrlError(
        'Could not load image from that URL. Verify it is a direct image link and try again.'
      );
    };

    probe.src = cleanUrl;
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFileError(null);
    setUrlError(null);
    setStatusMessage(null);

    const hasValidMime = file.type
      ? ALLOWED_WALLPAPER_MIMES.has(file.type)
      : ALLOWED_EXTENSION_RE.test(file.name);

    if (!hasValidMime) {
      setFileError(
        `Unsupported file format${file.type ? ` (${file.type})` : ''}. Choose PNG, JPEG, WebP, or AVIF.`
      );
      return;
    }

    if (file.size <= 0 || file.size > MAX_WALLPAPER_BYTES) {
      const mb = (file.size / (1024 * 1024)).toFixed(1);
      setFileError(
        file.size <= 0
          ? 'Selected image file is empty.'
          : `File is ${mb} MB. Maximum supported local 4K size is 25 MB.`
      );
      return;
    }

    probeIdRef.current += 1;
    clearActiveTimeout();
    setIsVerifyingUrl(false);
    setIsSavingFile(true);

    try {
      await setWallpaperFile(file);
      setPreviewImgError(false);
      setImgDimensions(null);
      setStatusMessage(`Mounted "${file.name}" into local IndexedDB storage.`);
    } catch (err) {
      setFileError(
        `Could not store image locally: ${err instanceof Error ? err.message : 'Storage error'}.`
      );
    } finally {
      setIsSavingFile(false);
    }
  };

  const handleReset = async () => {
    probeIdRef.current += 1;
    clearActiveTimeout();
    setIsVerifyingUrl(false);
    setUrlError(null);
    setFileError(null);
    setStatusMessage(null);
    setIsResetting(true);

    try {
      await resetWallpaper();
      setPreviewImgError(false);
      setImgDimensions(null);
      setStatusMessage('Restored default Procedural Night City skyline.');
    } catch (err) {
      setFileError(
        `Reset failed: ${err instanceof Error ? err.message : 'Unknown error'}.`
      );
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left: 16:9 Live Backdrop Preview */}
      <div className="min-w-0 lg:col-span-7">
        <CyberPanel
          accent="cyan"
          title="BACKDROP // 16:9 LIVE PREVIEW"
          subtitle="Active Night City Spatial Viewport"
        >
          <div className="space-y-3 p-4">
            <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/15 bg-[#03040A]">
              {mode === 'PROCEDURAL' ? (
                <ProceduralNightCityPreview fxEnabled={fxEnabled} />
              ) : mode === 'CUSTOM_FILE' && !previewSrc ? (
                wallpaperHydrationStatus === 'missing' ? (
                  <div
                    role="alert"
                    className="flex h-full w-full flex-col items-center justify-center gap-2.5 bg-[#05060C]/90 p-4 text-center"
                  >
                    <AlertTriangle className="h-7 w-7 text-[#FF6B8B]" />
                    <p className="text-xs font-semibold text-[#F8FAFC]">
                      Local 4K file missing from Vault IndexedDB
                    </p>
                    <p className="max-w-xs text-xs text-[#CBD5E1]">
                      Re-upload your local image file or reset to Procedural Night City.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2 pt-1">
                      <CyberButton
                        type="button"
                        variant="primary"
                        size="sm"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Upload className="h-3.5 w-3.5" /> RE-UPLOAD FILE
                      </CyberButton>
                      <CyberButton
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleReset()}
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> RESET SKYLINE
                      </CyberButton>
                    </div>
                  </div>
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center">
                    <ImageIcon className="h-7 w-7 text-[#00F0FF]" />
                    <p className="font-mono text-xs text-[#E2E8F0]">
                      Hydrating 4K file from Vault IndexedDB...
                    </p>
                  </div>
                )
              ) : previewSrc ? (
                <>
                  <img
                    src={previewSrc}
                    alt={`Active backdrop preview (${activeModeLabel})`}
                    onLoad={(ev) => {
                      setPreviewImgError(false);
                      setImgDimensions({
                        width: ev.currentTarget.naturalWidth,
                        height: ev.currentTarget.naturalHeight,
                      });
                    }}
                    onError={() => {
                      setPreviewImgError(true);
                      setImgDimensions(null);
                    }}
                    className="h-full w-full object-cover"
                  />
                  {previewImgError && (
                    <div
                      role="alert"
                      className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#05060C]/90 p-4 text-center"
                    >
                      <AlertTriangle className="h-6 w-6 text-[#FF6B8B]" />
                      <p className="text-xs font-semibold text-[#F8FAFC]">
                        Active custom backdrop image failed to render.
                      </p>
                      <p className="text-xs text-[#CBD5E1]">
                        Paste a working URL, upload a local file, or reset to Procedural Night City.
                      </p>
                    </div>
                  )}
                </>
              ) : (
                <ProceduralNightCityPreview fxEnabled={fxEnabled} />
              )}

              {/* Top Overlay Badges (no backdrop-filter inside CyberPanel) */}
              <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-center justify-between gap-2 p-3">
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-white/15 bg-[#05060C]/85 px-2.5 py-1 font-mono text-xs font-semibold text-[#F8FAFC]">
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#00F0FF]" />
                  <span className="truncate">
                    {activeModeLabel}
                    {mode === 'CUSTOM_FILE' && wallpaper.localFileName
                      ? ` — ${wallpaper.localFileName}`
                      : ''}
                  </span>
                </span>

                <span
                  className={`inline-flex items-center rounded-lg border bg-[#05060C]/85 px-2.5 py-1 font-mono text-xs font-bold ${
                    fxEnabled
                      ? 'border-[#00FF9F]/45 text-[#00FF9F]'
                      : 'border-[#FCEE09]/45 text-[#FCEE09]'
                  }`}
                >
                  {fxEnabled ? 'FX ON' : 'FX OFF'}
                </span>
              </div>
            </div>

            {/* Active Backdrop Metadata Strip */}
            <div className="spatial-subcard flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs">
              <div className="min-w-0 flex-1">
                <span className="font-mono text-[#CBD5E1]">SOURCE: </span>
                <span className="break-all font-mono font-semibold text-[#F8FAFC]">
                  {mode === 'PROCEDURAL'
                    ? 'Built-in Canvas Skyline (Megabuildings, Holograms, AVs, Neon Rain)'
                    : mode === 'CUSTOM_FILE'
                    ? wallpaper.localFileName ?? 'Local IndexedDB Image'
                    : wallpaper.customUrl ?? 'Custom Image URL'}
                </span>
              </div>
              {imgDimensions && mode !== 'PROCEDURAL' && (
                <span className="shrink-0 font-mono font-semibold text-[#00F0FF] tabular-nums">
                  {imgDimensions.width} × {imgDimensions.height}
                </span>
              )}
            </div>
          </div>
        </CyberPanel>
      </div>

      {/* Right: Custom 4K URL + Local Upload + Reset */}
      <div className="min-w-0 lg:col-span-5">
        <CyberPanel
          accent="magenta"
          title="CUSTOM 4K WALLPAPER"
          subtitle="Link External Image or Upload Local File"
        >
          <div className="space-y-4 p-4">
            {/* URL Input Form */}
            <form onSubmit={handleApplyUrl} className="space-y-2.5">
              <label
                htmlFor="wallpaper-url-input"
                className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[#E2E8F0]"
              >
                <Link2 className="h-3.5 w-3.5 text-[#00F0FF]" />
                PASTE 4K IMAGE URL
              </label>

              <input
                id="wallpaper-url-input"
                type="url"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (urlError) setUrlError(null);
                }}
                placeholder="https://... or data:image/png;base64,..."
                disabled={isBusy}
                className="min-h-[44px] w-full rounded-xl border border-white/15 bg-[#05060C]/45 px-3 font-mono text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none disabled:opacity-60"
              />

              <CyberButton
                type="submit"
                variant="cyan"
                size="md"
                disabled={isBusy}
                className="min-h-[44px] w-full"
              >
                <Link2 className="h-4 w-4" />
                {isVerifyingUrl ? 'VERIFYING IMAGE...' : 'APPLY URL'}
              </CyberButton>

              {urlError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[#FF003C]/45 bg-[#FF003C]/12 p-2.5 text-xs text-[#FFE4EC]"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF6B8B]" />
                  <span>{urlError}</span>
                </div>
              )}
            </form>

            {/* Local 4K File Upload */}
            <div className="spatial-subcard space-y-2.5 rounded-xl p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-[#F8FAFC]">
                  LOCAL 4K FILE (INDEXEDDB)
                </span>
                <span className="font-mono text-xs text-[#00F0FF]">MAX 25 MB</span>
              </div>

              <p className="text-xs leading-relaxed text-[#CBD5E1]">
                PNG, JPEG, WebP, or AVIF saved locally across reloads.
              </p>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/avif"
                className="hidden"
                onChange={(e) => void handleFileUpload(e)}
              />

              <CyberButton
                type="button"
                variant="primary"
                size="md"
                disabled={isBusy}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[44px] w-full"
              >
                <Upload className="h-4 w-4" />
                {isSavingFile ? 'MOUNTING 4K FILE...' : 'UPLOAD 4K IMAGE'}
              </CyberButton>

              {fileError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[#FF003C]/45 bg-[#FF003C]/12 p-2.5 text-xs text-[#FFE4EC]"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF6B8B]" />
                  <span>{fileError}</span>
                </div>
              )}
            </div>

            {/* Reset to Procedural Night City */}
            <div className="border-t border-white/10 pt-3">
              <CyberButton
                type="button"
                variant="ghost"
                size="md"
                disabled={mode === 'PROCEDURAL' || isBusy}
                onClick={() => void handleReset()}
                className="min-h-[44px] w-full"
              >
                <RotateCcw className="h-4 w-4" />
                {isResetting ? 'RESTORING SKYLINE...' : 'RESET TO PROCEDURAL NIGHT CITY'}
              </CyberButton>
            </div>

            {statusMessage && (
              <div
                aria-live="polite"
                className="flex items-start gap-2 rounded-xl border border-[#00FF9F]/40 bg-[#00FF9F]/10 p-2.5 text-xs text-[#E2E8F0]"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#00FF9F]" />
                <span>{statusMessage}</span>
              </div>
            )}
          </div>
        </CyberPanel>
      </div>
    </div>
  );
}

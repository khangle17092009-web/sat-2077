import { useState } from 'react';
import { Cloud, Database, LogOut, RefreshCw, Upload } from 'lucide-react';
import { useApp } from '../../store/AppContext';
import {
  isSupabaseConfigured,
  signInWithEmail,
  signUpWithEmail,
} from '../../lib/supabase';
import { CyberPanel } from '../../components/ui/CyberPanel';
import { CyberButton } from '../../components/ui/CyberButton';

export function CloudUplinkTab() {
  const { session, cloudStatus, syncNow, pullCloudNow, signOut } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMsg, setAuthMsg] = useState('');
  const [isAuthBusy, setIsAuthBusy] = useState(false);

  const isSyncing = cloudStatus === 'SYNCING';

  const handleAuthAction = async (mode: 'SIGN_IN' | 'SIGN_UP') => {
    if (isAuthBusy) return;
    const trimmedEmail = email.trim();
    const trimmedPassword = password.trim();
    if (!trimmedEmail || !trimmedPassword) {
      setAuthMsg('Enter both email and password.');
      return;
    }

    setIsAuthBusy(true);
    setAuthMsg('');
    try {
      const { error } =
        mode === 'SIGN_IN'
          ? await signInWithEmail(trimmedEmail, trimmedPassword)
          : await signUpWithEmail(trimmedEmail, trimmedPassword);
      setAuthMsg(
        error
          ? error.message
          : mode === 'SIGN_IN'
          ? 'Signed in!'
          : 'Check email or sign in!'
      );
    } catch (err) {
      setAuthMsg(
        err instanceof Error ? err.message : 'Authentication request failed.'
      );
    } finally {
      setIsAuthBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <CyberPanel accent="cyan" label="SUPABASE CLOUD UPLINK" className="min-w-0">
        <div className="space-y-4 p-5">
          <div className="spatial-subcard flex flex-wrap items-center justify-between gap-2 rounded-xl p-3.5 font-mono text-xs">
            <span className="flex min-w-0 items-center gap-2 text-[#00F0FF]">
              <Cloud className="h-4 w-4 shrink-0" />
              <span className="truncate">
                STATUS: {isSupabaseConfigured ? cloudStatus : 'LOCAL DECK MODE (ENV UNSET)'}
              </span>
            </span>
            <Database className="h-4 w-4 shrink-0 text-[#FCEE09]" />
          </div>

          {!isSupabaseConfigured ? (
            <div className="spatial-subcard space-y-1.5 rounded-xl border-l-2 border-[#FCEE09] bg-[#FCEE09]/[0.08] p-3.5 text-xs leading-relaxed text-[#E2E8F0]">
              <p className="font-bold text-[#FCEE09]">
                Full Local Mode Active (localStorage + IndexedDB).
              </p>
              <p className="text-[#CBD5E1]">
                To enable cross-device sync, run{' '}
                <code className="text-[#00F0FF]">supabase/schema.sql</code>, configure{' '}
                <code className="text-[#00F0FF]">.env</code> with your Supabase URL &amp; Anon Key,
                and restart.
              </p>
            </div>
          ) : session ? (
            <div className="space-y-3">
              <div className="break-all font-mono text-xs text-[#00FF9F]">
                CONNECTED AS: {session.user.email}
              </div>
              <div className="flex flex-wrap gap-2">
                <CyberButton
                  type="button"
                  variant="primary"
                  size="md"
                  disabled={isSyncing}
                  onClick={() => void syncNow()}
                  className="min-h-[44px]"
                >
                  <Upload className="h-4 w-4" /> {isSyncing ? 'SYNCING...' : 'PUSH STATE TO CLOUD'}
                </CyberButton>
                <CyberButton
                  type="button"
                  variant="cyan"
                  size="md"
                  disabled={isSyncing}
                  onClick={() => void pullCloudNow()}
                  className="min-h-[44px]"
                >
                  <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />{' '}
                  {isSyncing ? 'SYNCING...' : 'PULL FROM CLOUD'}
                </CyberButton>
                <CyberButton
                  type="button"
                  variant="crimson"
                  size="md"
                  disabled={isSyncing}
                  onClick={() => void signOut()}
                  className="min-h-[44px]"
                >
                  <LogOut className="h-4 w-4" /> SIGN OUT
                </CyberButton>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <input
                aria-label="Supabase account email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isAuthBusy}
                placeholder="Email address..."
                className="min-h-[44px] w-full rounded-xl border border-white/15 bg-[#05060C]/45 px-3 font-mono text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none disabled:opacity-60"
              />
              <input
                aria-label="Supabase account password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isAuthBusy}
                placeholder="Password..."
                className="min-h-[44px] w-full rounded-xl border border-white/15 bg-[#05060C]/45 px-3 font-mono text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none disabled:opacity-60"
              />
              <div className="flex flex-wrap gap-2">
                <CyberButton
                  type="button"
                  size="md"
                  variant="primary"
                  disabled={isAuthBusy}
                  onClick={() => void handleAuthAction('SIGN_IN')}
                  className="min-h-[44px]"
                >
                  {isAuthBusy ? 'AUTHENTICATING...' : 'SIGN IN'}
                </CyberButton>
                <CyberButton
                  type="button"
                  size="md"
                  variant="cyan"
                  disabled={isAuthBusy}
                  onClick={() => void handleAuthAction('SIGN_UP')}
                  className="min-h-[44px]"
                >
                  {isAuthBusy ? 'PROCESSING...' : 'CREATE ACCOUNT'}
                </CyberButton>
              </div>
              {authMsg && (
                <p role="status" className="font-mono text-xs text-[#FCEE09]">
                  {authMsg}
                </p>
              )}
            </div>
          )}
        </div>
      </CyberPanel>

      <CyberPanel accent="green" label="SYNC ARCHITECTURE" className="min-w-0">
        <div className="space-y-2.5 p-5 text-xs leading-relaxed text-[#CBD5E1]">
          <div className="spatial-subcard rounded-xl p-3">
            <div className="font-semibold text-[#F8FAFC]">Dual-Mode Local Persistence</div>
            <p className="mt-1">
              Exam attempts, Glitch Log entries, Study Set progress, and Markdown notes save locally
              with zero latency.
            </p>
          </div>
          <div className="spatial-subcard rounded-xl p-3">
            <div className="font-semibold text-[#F8FAFC]">Large PDF Streaming (&gt;50 MB)</div>
            <p className="mt-1">
              Heavy prep books stream directly via Google Drive Preview to avoid cloud upload caps.
            </p>
          </div>
          <div className="spatial-subcard rounded-xl p-3">
            <div className="font-semibold text-[#F8FAFC]">Portable JSON Backup</div>
            <p className="mt-1">
              Export or restore your full deck anytime from <span className="text-[#00F0FF]">INGEST // IMPORT</span>.
            </p>
          </div>
        </div>
      </CyberPanel>
    </div>
  );
}

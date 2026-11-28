import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl.startsWith('http') &&
    supabaseAnonKey.length > 20
);

let client: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!client) {
    client = createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
  }
  return client;
}

export async function getCurrentSession(): Promise<Session | null> {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session ?? null;
}

export async function signInWithEmail(email: string, password: string) {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured');
  return sb.auth.signInWithPassword({ email, password });
}

export async function signUpWithEmail(email: string, password: string) {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured');
  return sb.auth.signUp({ email, password });
}

export async function signOutCloud() {
  const sb = getSupabaseClient();
  if (!sb) return;
  await sb.auth.signOut();
}

export async function pushStateToCloud(userId: string, statePayload: unknown) {
  const sb = getSupabaseClient();
  if (!sb) return { error: new Error('Supabase is not configured') };
  return sb.from('sat_user_state').upsert(
    {
      user_id: userId,
      payload: statePayload,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  );
}

export async function pullStateFromCloud(userId: string) {
  const sb = getSupabaseClient();
  if (!sb) return { data: null, error: new Error('Supabase is not configured') };
  const { data, error } = await sb
    .from('sat_user_state')
    .select('payload, updated_at')
    .eq('user_id', userId)
    .maybeSingle();
  return { data, error };
}

export async function uploadPdfToCloud(userId: string, file: File): Promise<string | null> {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const safeName = `${userId}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const { error } = await sb.storage.from('sat-pdfs').upload(safeName, file, {
    contentType: 'application/pdf',
    upsert: false,
  });
  if (error) throw error;
  const { data } = sb.storage.from('sat-pdfs').getPublicUrl(safeName);
  return data.publicUrl;
}

import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabaseAnonKey, supabaseUrl } from './supabaseConfig';

export { isSupabaseConfigured } from './supabaseConfig';

let clientPromise: Promise<SupabaseClient> | null = null;

export async function getSupabaseClient(): Promise<SupabaseClient | null> {
  if (!isSupabaseConfigured) return null;
  if (!clientPromise) {
    clientPromise = import('@supabase/supabase-js').then(({ createClient }) =>
      createClient(supabaseUrl!, supabaseAnonKey!, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
        },
      })
    );
  }
  return clientPromise;
}

export async function getCurrentSession(): Promise<Session | null> {
  const sb = await getSupabaseClient();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session ?? null;
}

export async function signInWithEmail(email: string, password: string) {
  const sb = await getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured');
  return sb.auth.signInWithPassword({ email, password });
}

export async function signUpWithEmail(email: string, password: string) {
  const sb = await getSupabaseClient();
  if (!sb) throw new Error('Supabase is not configured');
  return sb.auth.signUp({ email, password });
}

export async function signOutCloud() {
  const sb = await getSupabaseClient();
  if (!sb) return;
  await sb.auth.signOut();
}

export async function pushStateToCloud(userId: string, statePayload: unknown) {
  const sb = await getSupabaseClient();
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
  const sb = await getSupabaseClient();
  if (!sb) return { data: null, error: new Error('Supabase is not configured') };
  const { data, error } = await sb
    .from('sat_user_state')
    .select('payload, updated_at')
    .eq('user_id', userId)
    .maybeSingle();
  return { data, error };
}

export async function uploadPdfToCloud(userId: string, file: File): Promise<string | null> {
  const sb = await getSupabaseClient();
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

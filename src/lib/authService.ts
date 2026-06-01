import { getSiteUrl, getSupabaseClient, isSupabaseConfigured } from "./supabaseClient";

export type AuthProfile = {
  id: string;
  email: string | null;
  name: string | null;
  avatarUrl: string | null;
};

export async function getCurrentProfile(): Promise<AuthProfile | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) return null;

  return {
    id: user.id,
    email: user.email ?? null,
    name: typeof user.user_metadata.name === "string" ? user.user_metadata.name : null,
    avatarUrl: typeof user.user_metadata.avatar_url === "string" ? user.user_metadata.avatar_url : null,
  };
}

export async function signInWithGoogle() {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error("Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.");
  }

  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: getSiteUrl(),
    },
  });
  if (error) throw error;
}

export async function signOut() {
  const supabase = getSupabaseClient();
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export function getAuthConfigStatus() {
  return isSupabaseConfigured() ? "configured" : "missing";
}

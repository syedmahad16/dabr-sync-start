import { getServiceSupabase } from "@/server/db";

/** Kept encrypted in Supabase Vault. Never send a value to a browser or a log. */
export async function getSecret(name: string): Promise<string | null> {
  const { data, error } = await getServiceSupabase().rpc("app_secret_get", { p_name: name });
  if (error) throw error;
  return (data as string | null) || null;
}

export async function setSecret(name: string, value: string | null): Promise<void> {
  const { error } = await getServiceSupabase().rpc("app_secret_set", {
    p_name: name,
    p_value: value,
  });
  // The database's own message could repeat the value, so it isn't passed on.
  if (error) throw new Error("Couldn't save the key. Please try again.");
}

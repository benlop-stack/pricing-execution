"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./config";

let client: SupabaseClient | undefined;

/** One Supabase client per browser tab; the session lives in cookies so the server can read it. */
export function supabaseBrowser(): SupabaseClient {
  return (client ??= createBrowserClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY));
}

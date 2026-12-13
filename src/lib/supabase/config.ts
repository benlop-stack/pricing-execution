/**
 * Supabase project for the app. These two values are public by design: they
 * ship to every browser. Access to data is controlled by row-level security in
 * the database (supabase/migrations), not by keeping these secret.
 * Override per environment with NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.
 */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://zqqgpzrzsprzddnkfqcx.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_rEUKig2WlvSXwKayYxfftQ_Pv7xNlYi";

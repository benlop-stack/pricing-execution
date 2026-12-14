/**
 * Public demo: visitors who aren't signed in see the sample data without an
 * account. Their dismissals and lever settings stay in their own browser.
 * Set NEXT_PUBLIC_PUBLIC_DEMO=false (in Vercel) to require sign-in again.
 */
export const PUBLIC_DEMO = process.env.NEXT_PUBLIC_PUBLIC_DEMO !== "false";

export const DEMO_WORKSPACE = {
  id: "demo",
  name: "Demo distributor",
  industry: "Electrical & HVAC distribution",
  data_source: "sample",
  role: "analyst",
} as const;

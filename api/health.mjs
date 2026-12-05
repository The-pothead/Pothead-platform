// PH-010: read-only runtime smoke probe; never returns credentials or upstream bodies.
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ status: "unavailable" });
  }
  const expected = "https://zwosrfdbjmdyieyorryt.supabase.co";
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (url !== expected || !key) return res.status(503).json({ status: "unavailable" });
  try {
    const upstream = await fetch(expected + "/auth/v1/health", { headers: { apikey: key }, redirect: "error", signal: AbortSignal.timeout(5000), cache: "no-store" });
    return res.status(upstream.ok ? 200 : 503).json({ status: upstream.ok ? "ok" : "unavailable" });
  } catch {
    return res.status(503).json({ status: "unavailable" });
  }
}

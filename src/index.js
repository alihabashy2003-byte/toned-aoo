const SUPABASE_URL = "https://xmixrymuvgfyqptfbuma.supabase.co";

async function getSupabaseUser(request, env) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const apiKey = env.SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!token || !apiKey) return null;

  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: apiKey,
    },
  });
  if (!res.ok) return null;
  return res.json();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return Response.json({ ok: true, app: "TONED" });
    }

    if (url.pathname === "/api/ai/plan" && request.method === "POST") {
      const user = await getSupabaseUser(request, env);
      if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
      if (!env.GEMINI_API_KEY) {
        return Response.json({ error: "Missing GEMINI_API_KEY secret" }, { status: 500 });
      }

      const body = await request.json().catch(() => ({}));
      const model = env.GEMINI_MODEL || "gemini-3.5-flash-lite";
      const prompt = [
        "Create a concise training and meal plan in plain structured sections (Calories, Protein, Meals, Training, Grocery).",
        `Goal: ${body.goal || "recomp"}`,
        `Notes: ${body.notes || "none"}`,
      ].join("\n");

      const gemRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": env.GEMINI_API_KEY,
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
          }),
        }
      );

      const data = await gemRes.json().catch(() => ({}));
      if (!gemRes.ok) {
        return Response.json({ error: "Gemini request failed", detail: data }, { status: 502 });
      }

      const text =
        data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("\n") || "";
      return Response.json({ plan: text });
    }

    if (url.pathname === "/api/plans/email" && request.method === "POST") {
      const user = await getSupabaseUser(request, env);
      if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
      if (!env.N8N_WEBHOOK_URL) {
        return Response.json({ error: "N8N_WEBHOOK_URL not configured" }, { status: 501 });
      }

      const payload = await request.json().catch(() => ({}));
      const res = await fetch(env.N8N_WEBHOOK_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(env.N8N_WEBHOOK_SECRET ? { "x-toned-secret": env.N8N_WEBHOOK_SECRET } : {}),
        },
        body: JSON.stringify({ ...payload, triggeredBy: user.email }),
      });

      return Response.json({ sent: res.ok, status: res.status });
    }

    if (url.pathname.startsWith("/api/")) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    return env.ASSETS.fetch(request);
  },
};

// Netlify Function: proxies Talking Pal requests to the Gemini API
// Keeps your GEMINI_API_KEY hidden on Netlify's servers.
//
// Set in Netlify -> Site configuration -> Environment variables:
//   Key:   GEMINI_API_KEY
//   Value: your Gemini API key (AIza...)

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const ALLOWED_MODELS = new Set([
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen",
  "gemini-helium",
  "gemini-4-neon",
  "gemini-4-carbon",
]);

export default async (req) => {
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: { message: "Method not allowed" } }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return new Response(
      JSON.stringify({
        error: {
          message:
            "Server is missing GEMINI_API_KEY. Add it in Netlify -> Site configuration -> Environment variables, then redeploy.",
        },
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  let payload;
  try {
    payload = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: { message: "Invalid JSON body" } }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const requestedModel = typeof payload.model === "string" ? payload.model.trim() : DEFAULT_MODEL;
  const model = ALLOWED_MODELS.has(requestedModel) ? requestedModel : DEFAULT_MODEL;
  const contents = Array.isArray(payload.contents) ? payload.contents : [];
  if (!contents.length) {
    return new Response(JSON.stringify({ error: { message: "No messages provided" } }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const geminiBody = {
    contents,
  };
  if (typeof payload.systemInstruction === "string" && payload.systemInstruction.trim()) {
    geminiBody.systemInstruction = {
      parts: [{ text: payload.systemInstruction.trim().slice(0, 4000) }],
    };
  }
  if (payload.useWebSearch === true) {
    geminiBody.tools = [{ google_search: {} }];
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

  try {
    const upstream = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(geminiBody),
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      return new Response(errText || JSON.stringify({ error: { message: `HTTP ${upstream.status}` } }), {
        status: upstream.status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(upstream.body, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
      },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: { message: (err && err.message) || "Upstream request failed" } }),
      { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
};

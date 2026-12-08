import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const evolutionUrl = Deno.env.get("EVOLUTION_API_URL");
    const instance = Deno.env.get("EVOLUTION_CRM_INSTANCE");
    const apiKey = Deno.env.get("EVOLUTION_CRM_API_KEY");

    if (!evolutionUrl || !instance || !apiKey) {
      return new Response(
        JSON.stringify({ error: "Variáveis de ambiente não configuradas" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const baseUrl = evolutionUrl.replace(/\/$/, "");

    const reqUrl = new URL(req.url);
    const action = reqUrl.searchParams.get("action");

    if (action === "rewebhook") {
      const setResp = await fetch(`${baseUrl}/webhook/set/${instance}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: apiKey },
        body: JSON.stringify({
          webhook: {
            enabled: true,
            url: `${Deno.env.get("SUPABASE_URL")}/functions/v1/evolution-webhook`,
            webhookByEvents: false,
            webhookBase64: false,
            events: ["MESSAGES_UPSERT"],
          },
        }),
      });
      const setResult = await setResp.json();
      return new Response(
        JSON.stringify({ success: setResp.ok, setResult }),
        { status: setResp.ok ? 200 : 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const url = `${baseUrl}/instance/connectionState/${instance}`;

    const response = await fetch(url, {
      method: "GET",
      headers: { apikey: apiKey },
    });

    const result = await response.json();
    const state = result?.instance?.state || result?.state || null;

    let webhook: unknown = null;
    try {
      const webhookResp = await fetch(`${baseUrl}/webhook/find/${instance}`, {
        method: "GET",
        headers: { apikey: apiKey },
      });
      webhook = await webhookResp.json();
    } catch (e) {
      webhook = { error: (e as Error).message };
    }

    return new Response(
      JSON.stringify({ success: response.ok, state, instance, result, webhook }),
      {
        status: response.ok ? 200 : 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (error) {
    console.error("evolution-status error:", error);
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

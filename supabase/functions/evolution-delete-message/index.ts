import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { message_id } = await req.json();
    if (!message_id) {
      return new Response(JSON.stringify({ error: "message_id é obrigatório" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: msg, error: msgError } = await supabase
      .from("crm_messages")
      .select("id, contact_id, direcao, evolution_message_id, deleted_at")
      .eq("id", message_id)
      .maybeSingle();
    if (msgError || !msg) {
      return new Response(JSON.stringify({ error: "Mensagem não encontrada" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Só é possível apagar "para todos" no WhatsApp a própria mensagem
    // enviada (fromMe) — mensagem recebida só pode ser ocultada do CRM.
    let whatsappDeleted = false;
    let whatsappError: string | null = null;
    if (msg.direcao === "enviada" && msg.evolution_message_id) {
      const { data: contato } = await supabase
        .from("crm_contacts")
        .select("telefone")
        .eq("id", msg.contact_id)
        .maybeSingle();

      const evolutionUrl = Deno.env.get("EVOLUTION_API_URL");
      const instance = Deno.env.get("EVOLUTION_CRM_INSTANCE");
      const apiKey = Deno.env.get("EVOLUTION_CRM_API_KEY");

      if (contato?.telefone && evolutionUrl && instance && apiKey) {
        const baseUrl = evolutionUrl.replace(/\/$/, "");
        const remoteJid = `${contato.telefone}@s.whatsapp.net`;
        const resp = await fetch(`${baseUrl}/chat/deleteMessageForEveryone/${instance}`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json", apikey: apiKey },
          body: JSON.stringify({
            id: msg.evolution_message_id,
            remoteJid,
            fromMe: true,
          }),
        });
        whatsappDeleted = resp.ok;
        if (!resp.ok) {
          whatsappError = await resp.text();
          console.error("[evolution-delete-message] erro na Evolution API:", whatsappError);
        }
      }
    }

    const { error: updError } = await supabase
      .from("crm_messages")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", message_id);
    if (updError) throw updError;

    return new Response(
      JSON.stringify({ success: true, whatsapp_deleted: whatsappDeleted, whatsapp_error: whatsappError }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error) {
    console.error("evolution-delete-message error:", error);
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

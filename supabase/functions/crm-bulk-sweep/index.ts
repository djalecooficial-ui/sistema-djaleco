import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Varredura geral: acha todos os contatos com IA ligada que estão com a
// última mensagem do cliente ainda sem resposta (função SQL
// crm_contacts_aguardando_resposta) e manda cada um pra crm-ai-respond com
// force_send=true — ou seja, responde E ENVIA direto, sem esperar
// aprovação humana, só nesta varredura (não liga o ai_auto_send permanente
// do contato). Pode ser chamada manualmente (botão no CRM) ou pelo cron
// periódico, pra pegar tanto conversas novas quanto respostas do cliente
// a uma mensagem enviada numa varredura anterior.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    const { data: pendentes, error: pendentesErr } = await supabase.rpc(
      "crm_contacts_aguardando_resposta",
    );
    if (pendentesErr) {
      console.error("[crm-bulk-sweep] erro ao buscar pendentes", pendentesErr);
      return new Response(JSON.stringify({ error: pendentesErr.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const contactIds = (pendentes ?? []).map((p: { contact_id: string }) => p.contact_id);

    let enviados = 0;
    let escalados = 0;
    let semMudanca = 0;
    let erros = 0;
    const detalhes: { contact_id: string; resultado: string }[] = [];

    for (const contactId of contactIds) {
      try {
        const resp = await fetch(`${supabaseUrl}/functions/v1/crm-ai-respond`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${serviceRoleKey}`,
          },
          body: JSON.stringify({ contact_id: contactId, force_send: true }),
        });
        const json = await resp.json().catch(() => ({}));

        if (!resp.ok) {
          erros++;
          detalhes.push({ contact_id: contactId, resultado: `erro: ${json?.error ?? resp.status}` });
        } else if (json?.action === "auto_sent") {
          enviados++;
          detalhes.push({ contact_id: contactId, resultado: "enviado" });
        } else if (json?.action === "escalate") {
          escalados++;
          detalhes.push({ contact_id: contactId, resultado: "escalado" });
        } else {
          semMudanca++;
          detalhes.push({ contact_id: contactId, resultado: json?.action ?? json?.reason ?? "sem_mudanca" });
        }
      } catch (e) {
        erros++;
        detalhes.push({ contact_id: contactId, resultado: `exceção: ${e}` });
        console.error("[crm-bulk-sweep] falha ao processar contato", contactId, e);
      }

      // Espaça as chamadas pra não sobrecarregar o gateway de IA e a
      // Evolution API numa varredura com muitos contatos de uma vez.
      await new Promise((r) => setTimeout(r, 1500 + Math.random() * 1000));
    }

    const resumo = {
      total: contactIds.length,
      enviados,
      escalados,
      sem_mudanca: semMudanca,
      erros,
      detalhes,
    };
    console.log("[crm-bulk-sweep] resumo", JSON.stringify(resumo));

    return new Response(JSON.stringify(resumo), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("crm-bulk-sweep error:", error);
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

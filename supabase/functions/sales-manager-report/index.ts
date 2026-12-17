import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function monthStart(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

function fmtMoeda(v: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const lovableKey = Deno.env.get("LOVABLE_API_KEY");

    const evolutionUrl = Deno.env.get("EVOLUTION_API_URL");
    const instance = Deno.env.get("EVOLUTION_CRM_INSTANCE");
    const apiKey = Deno.env.get("EVOLUTION_CRM_API_KEY");

    const { data: staffSetting } = await supabase
      .from("system_settings")
      .select("value")
      .eq("key", "staff_notificacao_telefone")
      .maybeSingle();
    const numeroStaff = staffSetting?.value ? String(staffSetting.value).replace(/\D/g, "") : null;

    if (!numeroStaff || !evolutionUrl || !instance || !apiKey) {
      return new Response(JSON.stringify({ skipped: true, reason: "sem_numero_staff_ou_evolution_configurado" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const now = new Date();
    const mesAtual = monthStart(now);
    const diasNoMes = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const diaAtual = now.getDate();

    const { data: meta } = await supabase
      .from("sales_goals")
      .select("meta_faturamento, meta_pedidos")
      .eq("mes", mesAtual)
      .maybeSingle();

    const { data: pedidosMesAtual } = await supabase
      .from("pedidos")
      .select("valor_bruto")
      .gte("data_pedido", mesAtual)
      .neq("status_pagamento", "pendente");

    const faturadoMesAtual = (pedidosMesAtual ?? []).reduce((s, p: any) => s + Number(p.valor_bruto), 0);
    const pedidosMesAtualCount = (pedidosMesAtual ?? []).length;
    const projecaoFechamento = diaAtual > 0 ? (faturadoMesAtual / diaAtual) * diasNoMes : 0;
    const percentMeta = meta?.meta_faturamento ? (faturadoMesAtual / meta.meta_faturamento) * 100 : null;

    const { data: funilRaw } = await supabase
      .from("crm_contacts")
      .select("status")
      .eq("origem", "whatsapp");
    const funil: Record<string, number> = {};
    for (const c of funilRaw ?? []) {
      const s = (c as any).status || "sem_status";
      funil[s] = (funil[s] || 0) + 1;
    }

    let linhas = [
      "Prestação de contas semanal — Gerente de Vendas",
      "",
      `Faturado em ${mesAtual.slice(0, 7)} até hoje (dia ${diaAtual}/${diasNoMes}): ${fmtMoeda(faturadoMesAtual)} em ${pedidosMesAtualCount} pedidos`,
      meta?.meta_faturamento
        ? `Meta do mês: ${fmtMoeda(meta.meta_faturamento)} (${percentMeta!.toFixed(0)}% atingido)`
        : "Meta do mês: não cadastrada",
      `Projeção de fechamento no ritmo atual: ${fmtMoeda(projecaoFechamento)}`,
      "",
      "Funil de vendas (WhatsApp) agora:",
      ...Object.entries(funil).map(([status, n]) => `- ${status}: ${n}`),
    ];

    // Se a IA estiver disponível, pede um resumo mais analítico; senão manda
    // o resumo factual puro mesmo (nunca deixa de prestar contas por causa
    // da IA estar fora do ar).
    if (lovableKey) {
      try {
        const aiResp = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Lovable-API-Key": lovableKey },
          body: JSON.stringify({
            model: "google/gemini-3-flash-preview",
            messages: [
              {
                role: "system",
                content:
                  "Você é o Gerente de Vendas da Djaleco. Escreva um resumo curto (máximo 6 linhas), direto e assertivo, em português correto sem emojis, para mandar por WhatsApp pro dono da loja, com base nos dados reais abaixo. Destaque 1-2 recomendações de ação concretas. Responda só o texto puro, sem JSON e sem markdown.",
              },
              { role: "user", content: linhas.join("\n") },
            ],
          }),
        });
        if (aiResp.ok) {
          const ai = await aiResp.json();
          const texto = (ai?.choices?.[0]?.message?.content || "").trim();
          if (texto) linhas = [texto];
        }
      } catch (e) {
        console.error("[sales-manager-report] falha ao gerar resumo via IA, usando resumo factual", e);
      }
    }

    const resp = await fetch(`${evolutionUrl.replace(/\/$/, "")}/message/sendText/${instance}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: apiKey },
      body: JSON.stringify({ number: numeroStaff, text: linhas.join("\n") }),
    });

    return new Response(JSON.stringify({ success: resp.ok, enviado: linhas.join("\n") }), {
      status: resp.ok ? 200 : 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("sales-manager-report error:", error);
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

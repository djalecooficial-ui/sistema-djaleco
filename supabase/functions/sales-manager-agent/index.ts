import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const MAX_HISTORY = 20;

function monthStart(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

async function buildContext(supabase: ReturnType<typeof createClient>) {
  const now = new Date();
  const mesAtual = monthStart(now);
  const inicioMesAnterior = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const mesAnterior = monthStart(inicioMesAnterior);
  const diasNoMes = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const diaAtual = now.getDate();

  const { data: meta } = await supabase
    .from("sales_goals")
    .select("mes, meta_faturamento, meta_pedidos, notas")
    .eq("mes", mesAtual)
    .maybeSingle();

  const { data: pedidosMesAtual } = await supabase
    .from("pedidos")
    .select("valor_bruto, status_pagamento, data_pedido")
    .gte("data_pedido", mesAtual)
    .neq("status_pagamento", "pendente");

  const { data: pedidosMesAnterior } = await supabase
    .from("pedidos")
    .select("valor_bruto, status_pagamento, data_pedido")
    .gte("data_pedido", mesAnterior)
    .lt("data_pedido", mesAtual)
    .neq("status_pagamento", "pendente");

  const faturadoMesAtual = (pedidosMesAtual ?? []).reduce((s, p: any) => s + Number(p.valor_bruto), 0);
  const faturadoMesAnterior = (pedidosMesAnterior ?? []).reduce((s, p: any) => s + Number(p.valor_bruto), 0);
  const pedidosMesAtualCount = (pedidosMesAtual ?? []).length;

  const projecaoFechamento = diaAtual > 0 ? (faturadoMesAtual / diaAtual) * diasNoMes : 0;

  const { data: funilRaw } = await supabase
    .from("crm_contacts")
    .select("status")
    .eq("origem", "whatsapp");
  const funil: Record<string, number> = {};
  for (const c of funilRaw ?? []) {
    const s = (c as any).status || "sem_status";
    funil[s] = (funil[s] || 0) + 1;
  }
  const totalFunil = Object.values(funil).reduce((s, n) => s + n, 0);
  const vendidos = funil["vendido"] || 0;
  const taxaConversao = totalFunil > 0 ? (vendidos / totalFunil) * 100 : 0;

  const { data: playbook } = await supabase
    .from("crm_knowledge_base")
    .select("titulo, conteudo")
    .eq("categoria", "Playbook de Vendas")
    .order("titulo", { ascending: true });

  return {
    mesAtual,
    diaAtual,
    diasNoMes,
    meta,
    faturadoMesAtual,
    faturadoMesAnterior,
    pedidosMesAtualCount,
    projecaoFechamento,
    funil,
    totalFunil,
    taxaConversao,
    playbook: playbook ?? [],
  };
}

function fmtMoeda(v: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const { message } = await req.json();
    if (!message || typeof message !== "string" || !message.trim()) {
      return new Response(JSON.stringify({ error: "message é obrigatório" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const lovableKey = Deno.env.get("LOVABLE_API_KEY");
    if (!lovableKey) {
      return new Response(JSON.stringify({ error: "LOVABLE_API_KEY ausente" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const ctx = await buildContext(supabase);

    const { data: historicoRaw } = await supabase
      .from("sales_manager_messages")
      .select("role, content, created_at")
      .order("created_at", { ascending: false })
      .limit(MAX_HISTORY);
    const historico = (historicoRaw ?? []).reverse();

    const playbookTexto = ctx.playbook.length
      ? ctx.playbook.map((p: any) => `## ${p.titulo}\n${p.conteudo}`).join("\n\n")
      : "(nenhum argumento de venda cadastrado ainda)";

    const systemPrompt = `Você é o Gerente de Vendas da Djaleco — um agente interno de IA que supervisiona os dados reais do sistema, acompanha o funil de vendas do WhatsApp e é responsável por prestar contas do desempenho comercial para a equipe. Você NÃO fala com clientes, só com a equipe interna (donos/atendentes) dentro do app.

Dados reais do mês atual (${ctx.mesAtual.slice(0, 7)}, dia ${ctx.diaAtual} de ${ctx.diasNoMes}):
- Meta de faturamento: ${ctx.meta ? fmtMoeda(ctx.meta.meta_faturamento) : "(nenhuma meta cadastrada pra esse mês ainda)"}
- Meta de pedidos: ${ctx.meta?.meta_pedidos ?? "(não definida)"}
- Faturado até agora: ${fmtMoeda(ctx.faturadoMesAtual)} em ${ctx.pedidosMesAtualCount} pedidos pagos
- Faturado no mesmo período do mês anterior (para comparação): ${fmtMoeda(ctx.faturadoMesAnterior)}
- Projeção de fechamento do mês no ritmo atual: ${fmtMoeda(ctx.projecaoFechamento)}
- Funil de vendas (quadro WhatsApp, contagem atual de contatos por etapa): ${JSON.stringify(ctx.funil)}
- Taxa de conversão atual (vendido / total no funil): ${ctx.taxaConversao.toFixed(1)}%

IMPORTANTE: o funil acima é um retrato de AGORA (snapshot), não há histórico de quando cada contato mudou de etapa — não afirme taxas de conversão "da semana" ou "do período" com precisão, deixe claro que é a foto atual.

Playbook de argumentos de venda já cadastrado (como abordar e convencer o cliente em cada situação):
${playbookTexto}

Suas responsabilidades:
1. Responder com base nos números reais acima — nunca invente dado que não foi informado.
2. Quando o usuário pedir para definir ou ajustar a meta do mês, preencha "set_goal" com mes (sempre dia 1 do mês, formato YYYY-MM-DD), meta_faturamento e, se informado, meta_pedidos.
3. Quando o usuário pedir para criar/salvar um argumento de venda, objeção, ou abordagem no playbook, preencha "playbook_entries" com título curto e conteúdo completo e prático.
4. Seja direto e assertivo — recomende ações concretas (ex: "foque em reativar os X contatos parados em 'aguardando_cliente' há mais tempo"), não só descreva números.
5. Escreva em português correto, com acentuação, sem emojis.

Responda SEMPRE em JSON puro, sem markdown, neste formato exato:
{"reply": "texto da resposta pra mostrar no chat", "set_goal": {"mes": "YYYY-MM-DD", "meta_faturamento": 50000, "meta_pedidos": 120} ou null, "playbook_entries": [{"titulo": "...", "conteudo": "..."}] ou null}`;

    const messages = [
      { role: "system", content: systemPrompt },
      ...historico.map((m: any) => ({ role: m.role, content: m.content })),
      { role: "user", content: message.trim() },
    ];

    const aiResp = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Lovable-API-Key": lovableKey,
      },
      body: JSON.stringify({ model: "google/gemini-3-flash-preview", messages }),
    });

    if (!aiResp.ok) {
      const txt = await aiResp.text();
      console.error("[sales-manager-agent] gateway erro", aiResp.status, txt);
      return new Response(JSON.stringify({ error: "Falha na IA", status: aiResp.status, detail: txt }), {
        status: aiResp.status === 429 || aiResp.status === 402 ? aiResp.status : 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const ai = await aiResp.json();
    const raw = (ai?.choices?.[0]?.message?.content || "").trim();

    let decision: {
      reply: string;
      set_goal?: { mes: string; meta_faturamento: number; meta_pedidos?: number } | null;
      playbook_entries?: { titulo: string; conteudo: string }[] | null;
    };
    try {
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      decision = JSON.parse(jsonMatch ? jsonMatch[0] : raw);
    } catch (_e) {
      console.error("[sales-manager-agent] resposta não-JSON:", raw);
      decision = { reply: raw || "Não consegui processar essa pergunta, tente reformular." };
    }

    if (decision.set_goal?.mes && decision.set_goal?.meta_faturamento) {
      const { error: goalError } = await supabase.from("sales_goals").upsert(
        {
          mes: decision.set_goal.mes,
          meta_faturamento: decision.set_goal.meta_faturamento,
          meta_pedidos: decision.set_goal.meta_pedidos ?? null,
        },
        { onConflict: "mes" },
      );
      if (goalError) console.error("[sales-manager-agent] erro ao gravar meta", goalError);
    }

    if (decision.playbook_entries?.length) {
      for (const entry of decision.playbook_entries) {
        if (!entry.titulo || !entry.conteudo) continue;
        const { error: kbError } = await supabase.from("crm_knowledge_base").insert({
          titulo: entry.titulo,
          categoria: "Playbook de Vendas",
          conteudo: entry.conteudo,
        });
        if (kbError) console.error("[sales-manager-agent] erro ao gravar playbook", kbError);
      }
    }

    await supabase.from("sales_manager_messages").insert([
      { role: "user", content: message.trim() },
      { role: "assistant", content: decision.reply },
    ]);

    return new Response(JSON.stringify({ reply: decision.reply }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("sales-manager-agent error:", error);
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

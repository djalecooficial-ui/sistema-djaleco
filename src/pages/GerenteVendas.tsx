import { useEffect, useMemo, useRef, useState } from "react";
import { AppLayout } from "@/components/layout/AppLayout";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Target, Send, Pencil, BookOpen, Bot, User } from "lucide-react";
import { toast } from "sonner";
import { Link } from "react-router-dom";

function fmtMoeda(v: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
}

function monthStart(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

type ChatMessage = { id: string; role: "user" | "assistant"; content: string; created_at: string };

export default function GerenteVendas() {
  const qc = useQueryClient();
  const now = new Date();
  const mesAtual = monthStart(now);
  const diasNoMes = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const diaAtual = now.getDate();

  const [goalOpen, setGoalOpen] = useState(false);
  const [goalForm, setGoalForm] = useState({ meta_faturamento: "", meta_pedidos: "" });
  const [chatInput, setChatInput] = useState("");
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const { data: meta } = useQuery({
    queryKey: ["sales_goal", mesAtual],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sales_goals")
        .select("*")
        .eq("mes", mesAtual)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: pedidosMesAtual } = useQuery({
    queryKey: ["pedidos_mes_atual", mesAtual],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("pedidos")
        .select("valor_bruto, status_pagamento")
        .gte("data_pedido", mesAtual)
        .neq("status_pagamento", "pendente");
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: funilRaw } = useQuery({
    queryKey: ["crm_contacts_funil"],
    queryFn: async () => {
      const { data, error } = await supabase.from("crm_contacts").select("status").eq("origem", "whatsapp");
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: playbook } = useQuery({
    queryKey: ["crm_knowledge_base", "Playbook de Vendas"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("crm_knowledge_base")
        .select("id, titulo, conteudo")
        .eq("categoria", "Playbook de Vendas")
        .order("titulo", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });

  const { data: chatHistory } = useQuery<ChatMessage[]>({
    queryKey: ["sales_manager_messages"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sales_manager_messages")
        .select("*")
        .order("created_at", { ascending: true })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as ChatMessage[];
    },
  });

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [chatHistory?.length]);

  const faturadoMesAtual = useMemo(
    () => (pedidosMesAtual ?? []).reduce((s, p) => s + Number(p.valor_bruto), 0),
    [pedidosMesAtual],
  );
  const projecaoFechamento = diaAtual > 0 ? (faturadoMesAtual / diaAtual) * diasNoMes : 0;
  const percentMeta = meta?.meta_faturamento ? (faturadoMesAtual / Number(meta.meta_faturamento)) * 100 : null;

  const funil = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of funilRaw ?? []) {
      const s = c.status || "sem_status";
      map[s] = (map[s] || 0) + 1;
    }
    return map;
  }, [funilRaw]);
  const totalFunil = Object.values(funil).reduce((s, n) => s + n, 0);
  const vendidos = funil["vendido"] || 0;
  const taxaConversao = totalFunil > 0 ? (vendidos / totalFunil) * 100 : 0;

  const FUNIL_LABELS: Record<string, string> = {
    novo: "Novo",
    em_atendimento: "Em Atendimento",
    aguardando_cliente: "Aguardando Cliente",
    vendido: "Vendido",
    nao_vendido: "Não Vendido",
  };

  const saveGoal = useMutation({
    mutationFn: async () => {
      const meta_faturamento = parseFloat(goalForm.meta_faturamento.replace(",", "."));
      if (!meta_faturamento || meta_faturamento <= 0) throw new Error("Informe uma meta de faturamento válida");
      const meta_pedidos = goalForm.meta_pedidos ? parseInt(goalForm.meta_pedidos, 10) : null;
      const { error } = await supabase
        .from("sales_goals")
        .upsert({ mes: mesAtual, meta_faturamento, meta_pedidos }, { onConflict: "mes" });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Meta do mês salva");
      qc.invalidateQueries({ queryKey: ["sales_goal", mesAtual] });
      setGoalOpen(false);
    },
    onError: (e: any) => toast.error(e.message ?? "Erro ao salvar meta"),
  });

  const openGoalDialog = () => {
    setGoalForm({
      meta_faturamento: meta?.meta_faturamento ? String(meta.meta_faturamento) : "",
      meta_pedidos: meta?.meta_pedidos ? String(meta.meta_pedidos) : "",
    });
    setGoalOpen(true);
  };

  const handleSendChat = async () => {
    const message = chatInput.trim();
    if (!message || sending) return;
    setSending(true);
    setChatInput("");
    qc.setQueryData<ChatMessage[]>(["sales_manager_messages"], (prev) => [
      ...(prev ?? []),
      { id: `temp-${Date.now()}`, role: "user", content: message, created_at: new Date().toISOString() },
    ]);
    try {
      const { data, error } = await supabase.functions.invoke("sales-manager-agent", { body: { message } });
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      await qc.invalidateQueries({ queryKey: ["sales_manager_messages"] });
      await qc.invalidateQueries({ queryKey: ["sales_goal", mesAtual] });
      await qc.invalidateQueries({ queryKey: ["crm_knowledge_base", "Playbook de Vendas"] });
    } catch (e: any) {
      toast.error(e.message ?? "Erro ao falar com o Gerente de Vendas");
      await qc.invalidateQueries({ queryKey: ["sales_manager_messages"] });
    } finally {
      setSending(false);
    }
  };

  return (
    <AppLayout>
      <div className="p-4 md:p-6 space-y-6 max-w-6xl mx-auto">
        <div className="flex items-center gap-2">
          <Target className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-bold">Gerente de Vendas</h1>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">Meta do mês</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xl font-bold">
                {meta?.meta_faturamento ? fmtMoeda(Number(meta.meta_faturamento)) : "—"}
              </p>
              <Dialog open={goalOpen} onOpenChange={setGoalOpen}>
                <DialogTrigger asChild>
                  <Button variant="ghost" size="sm" className="mt-1 h-7 px-2 text-xs" onClick={openGoalDialog}>
                    <Pencil className="h-3 w-3 mr-1" /> Editar
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Meta de {mesAtual.slice(0, 7)}</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <Label>Meta de faturamento (R$)</Label>
                      <Input
                        value={goalForm.meta_faturamento}
                        onChange={(e) => setGoalForm((f) => ({ ...f, meta_faturamento: e.target.value }))}
                        placeholder="Ex: 50000"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Meta de pedidos (opcional)</Label>
                      <Input
                        value={goalForm.meta_pedidos}
                        onChange={(e) => setGoalForm((f) => ({ ...f, meta_pedidos: e.target.value }))}
                        placeholder="Ex: 120"
                      />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button onClick={() => saveGoal.mutate()} disabled={saveGoal.isPending}>
                      Salvar
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">Faturado no mês</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xl font-bold">{fmtMoeda(faturadoMesAtual)}</p>
              {percentMeta !== null && (
                <p className="text-xs text-muted-foreground mt-1">{percentMeta.toFixed(0)}% da meta</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">Projeção de fechamento</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xl font-bold">{fmtMoeda(projecaoFechamento)}</p>
              <p className="text-xs text-muted-foreground mt-1">no ritmo atual (dia {diaAtual}/{diasNoMes})</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">Conversão do funil</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-xl font-bold">{taxaConversao.toFixed(1)}%</p>
              <p className="text-xs text-muted-foreground mt-1">{vendidos} vendidos de {totalFunil} no funil</p>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Funil de vendas (WhatsApp agora)</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            {Object.entries(funil).length === 0 && (
              <p className="text-sm text-muted-foreground">Nenhum contato no funil ainda.</p>
            )}
            {Object.entries(funil).map(([status, n]) => (
              <Badge key={status} variant="secondary" className="text-sm py-1.5 px-3">
                {FUNIL_LABELS[status] || status}: <span className="font-bold ml-1">{n}</span>
              </Badge>
            ))}
          </CardContent>
        </Card>

        <div className="grid md:grid-cols-3 gap-4">
          <Card className="md:col-span-2 flex flex-col h-[500px]">
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Bot className="h-4 w-4" /> Converse com o Gerente de Vendas
              </CardTitle>
            </CardHeader>
            <CardContent className="flex-1 flex flex-col min-h-0">
              <div ref={scrollRef} className="flex-1 overflow-y-auto space-y-3 pr-1">
                {(chatHistory ?? []).length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    Pergunte como estão as vendas do mês, peça uma recomendação, ou peça pra ele salvar uma meta ou
                    um argumento de venda no playbook.
                  </p>
                )}
                {(chatHistory ?? []).map((m) => (
                  <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm flex gap-2 ${
                        m.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted"
                      }`}
                    >
                      {m.role === "assistant" && <Bot className="h-4 w-4 shrink-0 mt-0.5" />}
                      <span className="whitespace-pre-wrap">{m.content}</span>
                      {m.role === "user" && <User className="h-4 w-4 shrink-0 mt-0.5" />}
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex gap-2 pt-3 border-t mt-3">
                <Textarea
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      handleSendChat();
                    }
                  }}
                  placeholder="Ex: como estamos indo esse mês? Monta um argumento pra objeção de preço."
                  rows={2}
                  className="resize-none"
                />
                <Button onClick={handleSendChat} disabled={!chatInput.trim() || sending} size="icon" className="shrink-0">
                  <Send className="h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <BookOpen className="h-4 w-4" /> Playbook de vendas
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 max-h-[420px] overflow-y-auto">
              {(playbook ?? []).length === 0 && (
                <p className="text-sm text-muted-foreground">
                  Nenhum argumento cadastrado ainda. Peça ao agente no chat, ou adicione na Base de Conhecimento.
                </p>
              )}
              {(playbook ?? []).map((p) => (
                <div key={p.id} className="text-sm border-b pb-2 last:border-0">
                  <p className="font-medium">{p.titulo}</p>
                  <p className="text-muted-foreground whitespace-pre-wrap">{p.conteudo}</p>
                </div>
              ))}
              <Button variant="link" size="sm" className="px-0" asChild>
                <Link to="/crm/base-conhecimento">Editar na Base de Conhecimento →</Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppLayout>
  );
}

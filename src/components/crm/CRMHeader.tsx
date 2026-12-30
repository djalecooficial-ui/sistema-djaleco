import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ArrowLeft, MessageSquare, BookOpen, Paperclip, Bell, Settings2, Zap, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import type { Board } from "./KanbanBoard";

export function CRMHeader({ board }: { board: Board }) {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | "unsupported">(
    typeof Notification === "undefined" ? "unsupported" : Notification.permission,
  );
  const [confirmSweepOpen, setConfirmSweepOpen] = useState(false);
  const [sweeping, setSweeping] = useState(false);

  const handleEnableNotifications = async () => {
    if (typeof Notification === "undefined") return;
    const result = await Notification.requestPermission();
    setNotifPermission(result);
  };

  const handleRunSweep = async () => {
    setConfirmSweepOpen(false);
    setSweeping(true);
    try {
      const { data, error } = await supabase.functions.invoke("crm-bulk-sweep", { body: {} });
      if (error) throw error;
      toast.success(
        `Varredura concluída: ${data?.enviados ?? 0} enviada(s), ${data?.escalados ?? 0} escalada(s) para humano, ${data?.sem_mudanca ?? 0} sem mudança, de ${data?.total ?? 0} contato(s) analisado(s).`,
      );
    } catch (e: any) {
      toast.error(`Falha na varredura: ${e?.message ?? e}`);
    } finally {
      setSweeping(false);
    }
  };

  return (
    <div className="flex items-center justify-between gap-3 flex-wrap">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => navigate("/")}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <MessageSquare className="h-5 w-5 text-primary" />
        <h1 className="text-2xl font-bold">CRM</h1>
      </div>

      <div className="flex items-center gap-1 rounded-md bg-muted p-1">
        <Button
          size="sm"
          variant={board === "whatsapp" ? "default" : "ghost"}
          className="h-7"
          onClick={() => navigate("/crm")}
        >
          Vendas WhatsApp
        </Button>
        <Button
          size="sm"
          variant={board === "site" ? "default" : "ghost"}
          className="h-7"
          onClick={() => navigate("/crm/site")}
        >
          Pedidos do Site
        </Button>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        {isAdmin && (
          <Button
            variant="outline"
            size="sm"
            className="border-destructive/50 text-destructive hover:bg-destructive/10"
            onClick={() => setConfirmSweepOpen(true)}
            disabled={sweeping}
          >
            {sweeping ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Zap className="h-4 w-4 mr-1" />}
            {sweeping ? "Varrendo..." : "Varredura Geral"}
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => navigate(`/crm/colunas?board=${board}`)}>
          <Settings2 className="h-4 w-4 mr-1" /> Colunas
        </Button>
        <Button variant="outline" size="sm" onClick={() => navigate("/crm/base-conhecimento")}>
          <BookOpen className="h-4 w-4 mr-1" /> Base de Conhecimento
        </Button>
        <Button variant="outline" size="sm" onClick={() => navigate("/crm/anexos")}>
          <Paperclip className="h-4 w-4 mr-1" /> Anexos
        </Button>
        {notifPermission === "default" && (
          <Button variant="outline" size="sm" onClick={handleEnableNotifications}>
            <Bell className="h-4 w-4 mr-1" /> Ativar notificações
          </Button>
        )}
        {notifPermission === "denied" && (
          <Badge variant="outline" className="text-xs text-muted-foreground">
            Notificações bloqueadas
          </Badge>
        )}
      </div>

      <AlertDialog open={confirmSweepOpen} onOpenChange={setConfirmSweepOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rodar varredura geral agora?</AlertDialogTitle>
            <AlertDialogDescription>
              A Sofia vai procurar <strong>todos os contatos</strong> (WhatsApp e Site) com IA ligada cuja
              última mensagem é do cliente e ainda não foi respondida, e vai <strong>responder e enviar
              sozinha</strong>, sem você aprovar antes. Quando ela não tiver certeza, escala para
              atendimento humano em vez de enviar. Essa mesma varredura também roda sozinha a cada 30
              minutos, então o resultado de agora é só um adiantamento manual.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRunSweep}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Rodar agora
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

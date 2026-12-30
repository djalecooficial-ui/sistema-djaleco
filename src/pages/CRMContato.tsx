import { useEffect, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { PedidoQuickViewDialog } from "@/components/crm/PedidoQuickViewDialog";
import { useContactCustomerInfo } from "@/hooks/useContactCustomerInfo";
import { useAuth } from "@/hooks/useAuth";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  ArrowLeft,
  Send,
  Package,
  StickyNote,
  ChevronDown,
  Pencil,
  Check,
  X,
  Download,
  Mic,
  Square,
  Trash2,
  FileText,
  RefreshCw,
  MoreVertical,
  UserCheck,
  UserPlus,
  Bot,
  Sparkles,
  Paperclip,
  ImagePlus,
  Banknote,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

const STATUS_OPTIONS = [
  { value: "novo", label: "Novo" },
  { value: "em_atendimento", label: "Em Atendimento" },
  { value: "aguardando", label: "Aguardando" },
  { value: "resolvido", label: "Resolvido" },
];

const STATUS_LABEL: Record<string, string> = Object.fromEntries(
  STATUS_OPTIONS.map((s) => [s.value, s.label]),
);

const ORIGEM_LABEL: Record<string, string> = {
  whatsapp: "WhatsApp",
  site: "Site",
  indicacao: "Indicação",
  outro: "Outro",
};

const ORIGEM_CLASS: Record<string, string> = {
  whatsapp: "bg-green-100 text-green-800 border-green-200",
  site: "bg-purple-100 text-purple-800 border-purple-200",
  indicacao: "bg-orange-100 text-orange-800 border-orange-200",
  outro: "bg-muted text-muted-foreground",
};

const currency = (v: number | null | undefined) =>
  (v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const onlyDigits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

const initialsOf = (name: string | null | undefined, fallback: string) =>
  (name && name.trim()
    ? name.trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join("")
    : fallback.slice(-2)
  ).toUpperCase();

export default function CRMContato() {
  const { id } = useParams<{ id: string }>();
  const contactId = id ? String(id) : undefined;
  const qc = useQueryClient();
  const { isAdmin } = useAuth();

  const [notas, setNotas] = useState("");
  const [confirmAutoSendOpen, setConfirmAutoSendOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [pedidosOpen, setPedidosOpen] = useState(true);
  // No celular, o perfil (status/pedidos/anotações) fica recolhido por
  // padrão — com contatos que têm vários pedidos/carrinhos vinculados, o
  // perfil sozinho já ocupava a tela toda e o chat (onde está a sugestão
  // da IA e o campo de responder) nunca aparecia, mesmo rolando a tela.
  const [perfilExpandido, setPerfilExpandido] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<any[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Audio recording
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordCancelledRef = useRef(false);
  const [sendingAudio, setSendingAudio] = useState(false);
  const [transcribingId, setTranscribingId] = useState<string | null>(null);
  const [reprocessingId, setReprocessingId] = useState<string | null>(null);
  const [refreshingProfile, setRefreshingProfile] = useState(false);
  const [pedidoModalId, setPedidoModalId] = useState<string | null>(null);
  const [deleteMsgId, setDeleteMsgId] = useState<string | null>(null);

  const { data: contato, isLoading } = useQuery({
    queryKey: ["crm_contact", contactId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("crm_contacts")
        .select("*")
        .eq("id", contactId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!contactId,
  });

  useEffect(() => {
    setNotas(contato?.notas ?? "");
    setNameDraft(contato?.nome ?? "");
  }, [contato?.id]);

  // Toda sugestão nova vem com todas as mensagens marcadas por padrão
  useEffect(() => {
    const qtd = Array.isArray(contato?.ai_suggestion) ? (contato!.ai_suggestion as string[]).length : 0;
    setSuggestionSelected(Array(qtd).fill(true));
  }, [contato?.ai_suggestion_at]);

  const updateContact = useMutation({
    mutationFn: async (
      patch: Partial<{ nome: string; status: string; notas: string; ai_enabled: boolean; ai_auto_send: boolean }>,
    ) => {
      const { error } = await supabase
        .from("crm_contacts")
        .update(patch)
        .eq("id", contactId!);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["crm_contact", contactId] });
    },
    onError: (e: any) => toast.error(e.message ?? "Erro ao atualizar"),
  });

  const tel = onlyDigits(contato?.telefone);
  const { data: customerInfo } = useContactCustomerInfo(contato?.telefone);
  const { data: pedidos } = useQuery({
    queryKey: ["crm_contact_pedidos", contactId, tel],
    enabled: !!contato && !!tel,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("pedidos")
        .select("id, numero_pedido, data_pedido, valor_bruto, cliente_telefone, observacoes_pedido")
        .order("data_pedido", { ascending: false });
      if (error) throw error;
      const suffix = tel.slice(-8);
      return (data ?? []).filter((p) =>
        onlyDigits(p.cliente_telefone).endsWith(suffix),
      );
    },
  });

  // Initial fetch of messages
  useEffect(() => {
    if (!contactId) return;
    console.log("CRMContato contactId:", contactId);
    const fetchMessages = async () => {
      const { data, error } = await supabase
        .from("crm_messages")
        .select("*")
        .eq("contact_id", contactId)
        .is("deleted_at", null)
        .order("created_at", { ascending: true });
      if (error) {
        console.error("Erro ao buscar mensagens:", error);
        return;
      }
      setMessages(data ?? []);
    };
    fetchMessages();
  }, [contactId]);

  // unread_count só zera quando a loja realmente responde (ver trigger
  // crm_messages_after_insert) — abrir a conversa não marca como lido
  // sozinho, pra ela não sumir da fila de "não respondidas" só por ter
  // sido vista.

  // Realtime subscription for new messages
  useEffect(() => {
    if (!contactId) return;
    const channel = supabase
      .channel(`crm-messages-${contactId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "crm_messages",
          filter: `contact_id=eq.${contactId}`,
        },
        (payload) => {
          console.log("Realtime INSERT recebido:", payload.new);
          setMessages((prev) => {
            const isDuplicate = prev.some((m) => m.id === payload.new.id);
            if (isDuplicate) return prev;
            // Remove qualquer bolha otimista (id temp-*) que corresponda a essa
            // mensagem real que acabou de chegar, pra não duplicar na tela.
            const semOtimista = prev.filter(
              (m) =>
                !(
                  String(m.id).startsWith("temp-") &&
                  m.direcao === (payload.new as any).direcao &&
                  m.conteudo === (payload.new as any).conteudo
                ),
            );
            return [...semOtimista, payload.new as any];
          });
        },
      )
      .subscribe((status) => {
        console.log("Realtime subscription status:", status);
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [contactId]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length]);

  const clearPendingFile = () => {
    if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    setPendingFile(null);
    setPendingPreviewUrl(null);
  };

  const stagePendingFile = (file: File) => {
    clearPendingFile();
    setPendingFile(file);
    if (file.type.startsWith("image/")) {
      setPendingPreviewUrl(URL.createObjectURL(file));
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          stagePendingFile(file);
        }
        break;
      }
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) stagePendingFile(file);
    e.target.value = "";
  };

  const handleSendPendingFile = async () => {
    if (!contato || sending || !pendingFile) return;
    setSending(true);
    const caption = draft.trim();
    try {
      const mime = pendingFile.type || "application/octet-stream";
      const ext = pendingFile.name.includes(".")
        ? pendingFile.name.split(".").pop()
        : mime.split("/")[1]?.split("+")[0] || "bin";
      const fileName = pendingFile.name || `arquivo.${ext}`;
      const path = `${contato.id}/enviado-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("crm-media")
        .upload(path, pendingFile, { contentType: mime, upsert: true });
      if (upErr) throw upErr;
      const { data: pub } = supabase.storage.from("crm-media").getPublicUrl(path);

      const { data: sendResp, error: fnError } = await supabase.functions.invoke("evolution-send-message", {
        body: {
          telefone: contato.telefone,
          contact_id: contato.id,
          media_url: pub.publicUrl,
          media_mime: mime,
          media_filename: fileName,
          media_caption: caption || undefined,
        },
      });
      if (fnError) throw fnError;
      const evolutionMessageId = (sendResp as any)?.evolution_message_id ?? null;
      const mediaType = mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : "document";

      const insertPayload: any = {
        contact_id: contato.id,
        conteudo: "",
        direcao: "enviada",
        media_type: mediaType,
        media_mime: mime,
        media_url: pub.publicUrl,
        media_filename: fileName,
        caption: caption || null,
        ...(evolutionMessageId ? { evolution_message_id: evolutionMessageId } : {}),
      };
      const { error: insertError } = evolutionMessageId
        ? await supabase
            .from("crm_messages")
            .upsert(insertPayload, { onConflict: "evolution_message_id", ignoreDuplicates: true })
        : await supabase.from("crm_messages").insert(insertPayload);
      if (insertError) throw insertError;

      clearPendingFile();
      setDraft("");
    } catch (e: any) {
      toast.error(e.message ?? "Erro ao enviar arquivo");
    } finally {
      setSending(false);
    }
  };

  const handleSend = async () => {
    if (pendingFile) {
      await handleSendPendingFile();
      return;
    }
    const text = draft.trim();
    if (!text || !contato || sending) return;
    setSending(true);

    // Se a última mensagem foi do cliente, essa resposta manual vira um
    // exemplo de estilo pra IA aprender a escrever como o atendente escreve.
    const ultimaMsg = messages[messages.length - 1];
    const perguntaCliente =
      ultimaMsg && ultimaMsg.direcao === "recebida"
        ? ultimaMsg.transcription || ultimaMsg.conteudo || (ultimaMsg.media_type ? `[${ultimaMsg.media_type}]` : null)
        : null;

    const tempId = `temp-${Date.now()}`;
    const optimisticMsg = {
      id: tempId,
      contact_id: contato.id,
      conteudo: text,
      direcao: "enviada",
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticMsg]);
    setDraft("");

    try {
      const { data: sendResp, error: fnError } = await supabase.functions.invoke(
        "evolution-send-message",
        { body: { telefone: contato.telefone, mensagem: text, contact_id: contato.id } },
      );
      if (fnError) throw fnError;

      const evolutionMessageId =
        (sendResp as any)?.evolution_message_id ?? null;

      const insertPayload = {
        contact_id: contato.id,
        conteudo: text,
        direcao: "enviada",
        ...(evolutionMessageId ? { evolution_message_id: evolutionMessageId } : {}),
      };

      const { error: insertError } = evolutionMessageId
        ? await supabase
            .from("crm_messages")
            .upsert(insertPayload, {
              onConflict: "evolution_message_id",
              ignoreDuplicates: true,
            })
        : await supabase.from("crm_messages").insert(insertPayload);
      if (insertError) throw insertError;
      // Fallback caso o realtime demore: some a bolha otimista já aqui.
      setMessages((prev) => prev.filter((m) => m.id !== tempId));

      if (perguntaCliente) {
        supabase
          .from("crm_response_examples")
          .insert({ contact_id: contato.id, pergunta_cliente: perguntaCliente, resposta_humana: text })
          .then(({ error }) => {
            if (error) console.error("[response_examples] erro ao salvar exemplo", error);
          });
      }
    } catch (e: any) {
      toast.error(e.message ?? "Erro ao enviar mensagem");
    } finally {
      setSending(false);
    }
  };

  const [importing, setImporting] = useState(false);
  const [generatingSuggestion, setGeneratingSuggestion] = useState(false);
  const [approvingSuggestion, setApprovingSuggestion] = useState(false);
  const [regeneratingSuggestion, setRegeneratingSuggestion] = useState(false);
  const [suggestionFeedback, setSuggestionFeedback] = useState("");
  const [suggestionSelected, setSuggestionSelected] = useState<boolean[]>([]);
  const [suggestionCollapsed, setSuggestionCollapsed] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [sendingAttachmentId, setSendingAttachmentId] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: attachments } = useQuery({
    queryKey: ["crm_attachments"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("crm_attachments")
        .select("*")
        .order("categoria", { ascending: true, nullsFirst: false })
        .order("titulo", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
    enabled: attachOpen,
  });

  const suggestionAnexoId = (contato as any)?.ai_suggestion_anexo_id as string | null | undefined;
  const { data: suggestionAnexo } = useQuery({
    queryKey: ["crm_suggestion_anexo", suggestionAnexoId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("crm_attachments")
        .select("*")
        .eq("id", suggestionAnexoId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!suggestionAnexoId,
  });
  // Marcado por padrão: feedback ao regenerar deve virar regra permanente na
  // Base de Conhecimento (vale pra toda conversa), não só pra essa resposta —
  // antes vinha desmarcado e dado novo (ex: info da loja) ficava só ali.
  const [saveFeedbackAsRule, setSaveFeedbackAsRule] = useState(true);

  const pickAudioMime = () => {
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
      "audio/ogg;codecs=opus",
    ];
    for (const m of candidates) {
      // @ts-ignore
      if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported?.(m)) return m;
    }
    return "";
  };

  const startRecording = async () => {
    if (recording || sendingAudio) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickAudioMime();
      const mr = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recordedChunksRef.current = [];
      recordCancelledRef.current = false;
      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recordTimerRef.current) {
          clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        setRecording(false);
        if (recordCancelledRef.current) {
          recordedChunksRef.current = [];
          setRecordingSeconds(0);
          return;
        }
        const blob = new Blob(recordedChunksRef.current, {
          type: mr.mimeType || "audio/webm",
        });
        recordedChunksRef.current = [];
        setRecordingSeconds(0);
        await sendRecordedAudio(blob);
      };
      mediaRecorderRef.current = mr;
      mr.start();
      setRecording(true);
      setRecordingSeconds(0);
      recordTimerRef.current = setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch (e: any) {
      toast.error("Não foi possível acessar o microfone");
      console.error(e);
    }
  };

  const stopRecording = (cancel: boolean) => {
    const mr = mediaRecorderRef.current;
    if (!mr) return;
    recordCancelledRef.current = cancel;
    if (mr.state !== "inactive") mr.stop();
  };

  const blobToBase64 = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        const idx = result.indexOf(",");
        resolve(idx >= 0 ? result.slice(idx + 1) : result);
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });

  const sendRecordedAudio = async (blob: Blob) => {
    if (!contato) return;
    setSendingAudio(true);
    try {
      const base64 = await blobToBase64(blob);
      const { data: sendResp, error: fnError } = await supabase.functions.invoke(
        "evolution-send-message",
        {
          body: {
            telefone: contato.telefone,
            contact_id: contato.id,
            audio_base64: base64,
          },
        },
      );
      if (fnError) throw fnError;
      const evolutionMessageId = (sendResp as any)?.evolution_message_id ?? null;

      // Upload to bucket for local playback
      const ext = (blob.type.includes("mp4") || blob.type.includes("m4a")) ? "m4a" : "webm";
      const path = `${contato.id}/sent-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("crm-media")
        .upload(path, blob, { contentType: blob.type || "audio/webm", upsert: true });
      let publicUrl: string | null = null;
      if (!upErr) {
        const { data: pub } = supabase.storage.from("crm-media").getPublicUrl(path);
        publicUrl = pub.publicUrl;
      } else {
        console.error("upload audio enviado:", upErr);
      }

      const insertPayload: any = {
        contact_id: contato.id,
        conteudo: "",
        direcao: "enviada",
        media_type: "audio",
        media_mime: blob.type || "audio/webm",
        media_url: publicUrl,
        ...(evolutionMessageId ? { evolution_message_id: evolutionMessageId } : {}),
      };
      const { error: insertError } = evolutionMessageId
        ? await supabase
            .from("crm_messages")
            .upsert(insertPayload, {
              onConflict: "evolution_message_id",
              ignoreDuplicates: true,
            })
        : await supabase.from("crm_messages").insert(insertPayload);
      if (insertError) throw insertError;
      toast.success("Áudio enviado");
    } catch (e: any) {
      toast.error(e.message ?? "Erro ao enviar áudio");
    } finally {
      setSendingAudio(false);
    }
  };

  const handleReprocessMedia = async (messageId: string) => {
    setReprocessingId(messageId);
    try {
      const { data, error } = await supabase.functions.invoke(
        "crm-reprocess-media",
        { body: { message_id: messageId } },
      );
      if (error) throw error;
      const mediaUrl = (data as any)?.media_url;
      if (mediaUrl) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId ? { ...m, media_url: mediaUrl, media_type: m.media_type ?? "audio" } : m,
          ),
        );
        toast.success("Mídia recuperada");
      } else {
        toast.warning("Mídia não disponível");
      }
    } catch (e: any) {
      // supabase.functions.invoke só expõe uma mensagem genérica em `e.message`
      // quando a function responde um erro (status != 2xx) — o corpo JSON de
      // verdade (com a mensagem específica, tipo "visualização única") vem
      // dentro de `e.context`, a Response bruta.
      let friendly: string | null = null;
      try {
        const body = await e?.context?.json?.();
        if (body?.error) friendly = body.error;
      } catch {
        /* mantém o fallback genérico abaixo */
      }
      toast.error(friendly ?? e.message ?? "Erro ao reprocessar mídia");
    } finally {
      setReprocessingId(null);
    }
  };

  const handleTranscribe = async (messageId: string) => {
    setTranscribingId(messageId);
    try {
      const { data, error } = await supabase.functions.invoke(
        "crm-transcribe-audio",
        { body: { message_id: messageId } },
      );
      if (error) throw error;
      const transcription = (data as any)?.transcription ?? "";
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, transcription } : m)),
      );
      if (!transcription) toast.warning("Transcrição vazia");
    } catch (e: any) {
      toast.error(e.message ?? "Erro ao transcrever");
    } finally {
      setTranscribingId(null);
    }
  };

  const handleImportHistory = async () => {
    if (!contactId || importing) return;
    setImporting(true);
    try {
      const { data, error } = await supabase.functions.invoke(
        "evolution-import-history",
        { body: { contact_id: contactId } },
      );
      if (error) throw error;
      const imported = (data as any)?.imported ?? 0;
      const debug = (data as any)?.debug;
      if (imported > 0) {
        toast.success(`${imported} mensagem(ns) importada(s)`);
      } else {
        const attempts = debug?.attempts as any[] | undefined;
        const desc = attempts?.length
          ? attempts
              .map((a) => `${a.remoteJid}: status ${a.status}, ${a.count} msgs`)
              .join(" | ")
          : "Sem dados de debug";
        toast.warning("Nenhuma mensagem encontrada na Evolution", {
          description: desc,
          duration: 10000,
        });
        console.log("[import-history] debug:", debug);
      }
      // Refetch
      const { data: msgs } = await supabase
        .from("crm_messages")
        .select("*")
        .eq("contact_id", contactId)
        .is("deleted_at", null)
        .order("created_at", { ascending: true });
      setMessages(msgs ?? []);
    } catch (e: any) {
      toast.error(e.message ?? "Erro ao importar histórico");
    } finally {
      setImporting(false);
    }
  };

  const handleGenerateSuggestion = async () => {
    if (!contactId || generatingSuggestion) return;
    setGeneratingSuggestion(true);
    try {
      const { data, error } = await supabase.functions.invoke("crm-ai-respond", {
        body: { contact_id: contactId },
      });
      if (error) throw error;
      const action = (data as any)?.action;
      if (action === "escalate") {
        toast.info("A IA avaliou que essa conversa precisa de um atendente humano");
      } else if (action === "reply") {
        const anexo = (data as any)?.anexo;
        toast.success(anexo ? `Sugestão pronta (com anexo: ${anexo})` : "Sugestão pronta");
      }
      qc.invalidateQueries({ queryKey: ["crm_contact", contactId] });
    } catch (e: any) {
      toast.error(e.message ?? "Erro ao gerar sugestão");
    } finally {
      setGeneratingSuggestion(false);
    }
  };

  const handleEditSuggestion = (mensagens: string[]) => {
    setDraft(mensagens.join("\n\n"));
    supabase
      .from("crm_contacts")
      .update({ ai_suggestion: null, ai_suggestion_anexo_id: null })
      .eq("id", contactId!)
      .then(() => qc.invalidateQueries({ queryKey: ["crm_contact", contactId] }));
  };

  const handleDiscardSuggestion = () => {
    supabase
      .from("crm_contacts")
      .update({ ai_suggestion: null, ai_suggestion_anexo_id: null })
      .eq("id", contactId!)
      .then(() => qc.invalidateQueries({ queryKey: ["crm_contact", contactId] }));
    setSuggestionFeedback("");
    setSaveFeedbackAsRule(true);
  };

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const handleApproveAndSend = async (mensagens: string[]) => {
    if (!contato || approvingSuggestion) return;
    setApprovingSuggestion(true);
    try {
      for (let i = 0; i < mensagens.length; i++) {
        const texto = mensagens[i];
        const { data: sendResp, error: fnError } = await supabase.functions.invoke(
          "evolution-send-message",
          { body: { telefone: contato.telefone, mensagem: texto, contact_id: contato.id } },
        );
        if (fnError) throw fnError;
        const evolutionMessageId = (sendResp as any)?.evolution_message_id ?? null;
        const insertPayload = {
          contact_id: contato.id,
          conteudo: texto,
          direcao: "enviada",
          is_ai_generated: true,
          ...(evolutionMessageId ? { evolution_message_id: evolutionMessageId } : {}),
        };
        const { error: insertError } = evolutionMessageId
          ? await supabase
              .from("crm_messages")
              .upsert(insertPayload, { onConflict: "evolution_message_id", ignoreDuplicates: true })
          : await supabase.from("crm_messages").insert(insertPayload);
        if (insertError) throw insertError;

        if (i < mensagens.length - 1 || suggestionAnexo) {
          await sleep(1200 + Math.random() * 900);
        }
      }

      if (suggestionAnexo) {
        await sendAnexo(
          {
            id: suggestionAnexo.id,
            file_url: suggestionAnexo.file_url,
            file_name: suggestionAnexo.file_name,
            file_mime: suggestionAnexo.file_mime,
          },
          true,
        );
      }

      const patch: Record<string, unknown> = { ai_suggestion: null, ai_suggestion_anexo_id: null };
      // Avança automaticamente pra "Confirmação Enviada" no quadro de
      // Pedidos do Site, quando ainda estava aguardando o envio.
      if (contato.origem === "site" && (contato as any).status === "aguardando_envio") {
        patch.status = "confirmacao_enviada";
      }
      await supabase.from("crm_contacts").update(patch).eq("id", contato.id);
      qc.invalidateQueries({ queryKey: ["crm_contact", contactId] });
      setSuggestionFeedback("");
      setSaveFeedbackAsRule(false);
      toast.success("Mensagens enviadas");
    } catch (e: any) {
      toast.error(e.message ?? "Erro ao enviar a sugestão");
    } finally {
      setApprovingSuggestion(false);
    }
  };

  const handleRegenerateWithFeedback = async () => {
    if (!contactId || regeneratingSuggestion || !suggestionFeedback.trim()) return;
    setRegeneratingSuggestion(true);
    try {
      if (saveFeedbackAsRule) {
        const { error: kbError } = await supabase.from("crm_knowledge_base").insert({
          titulo: `Diretriz: ${suggestionFeedback.trim().slice(0, 60)}`,
          categoria: "Diretrizes de resposta",
          conteudo: suggestionFeedback.trim(),
        });
        if (kbError) throw kbError;
      }
      const { data, error } = await supabase.functions.invoke("crm-ai-respond", {
        body: { contact_id: contactId, feedback: suggestionFeedback.trim() },
      });
      if (error) throw error;
      const action = (data as any)?.action;
      if (action === "escalate") {
        toast.info("A IA avaliou que essa conversa precisa de um atendente humano");
      } else {
        toast.success("Sugestão regenerada");
      }
      setSuggestionFeedback("");
      setSaveFeedbackAsRule(true);
      qc.invalidateQueries({ queryKey: ["crm_contact", contactId] });
    } catch (e: any) {
      toast.error(e.message ?? "Erro ao regenerar sugestão");
    } finally {
      setRegeneratingSuggestion(false);
    }
  };

  const sendAnexo = async (
    anexo: { id: string; file_url: string; file_name: string; file_mime: string },
    isAiGenerated = false,
  ) => {
    if (!contato) return;
    const { data: sendResp, error: fnError } = await supabase.functions.invoke(
      "evolution-send-message",
      {
        body: {
          telefone: contato.telefone,
          contact_id: contato.id,
          media_url: anexo.file_url,
          media_mime: anexo.file_mime,
          media_filename: anexo.file_name,
        },
      },
    );
    if (fnError) throw fnError;
    const evolutionMessageId = (sendResp as any)?.evolution_message_id ?? null;
    const mediaType = anexo.file_mime.startsWith("image/")
      ? "image"
      : anexo.file_mime.startsWith("video/")
      ? "video"
      : "document";

    const insertPayload: any = {
      contact_id: contato.id,
      conteudo: "",
      direcao: "enviada",
      is_ai_generated: isAiGenerated,
      media_type: mediaType,
      media_mime: anexo.file_mime,
      media_url: anexo.file_url,
      media_filename: anexo.file_name,
      ...(evolutionMessageId ? { evolution_message_id: evolutionMessageId } : {}),
    };
    const { error: insertError } = evolutionMessageId
      ? await supabase
          .from("crm_messages")
          .upsert(insertPayload, { onConflict: "evolution_message_id", ignoreDuplicates: true })
      : await supabase.from("crm_messages").insert(insertPayload);
    if (insertError) throw insertError;
  };

  const handleSendAttachment = async (anexo: {
    id: string;
    file_url: string;
    file_name: string;
    file_mime: string;
    titulo: string;
  }) => {
    if (!contato || sendingAttachmentId) return;
    setSendingAttachmentId(anexo.id);
    try {
      await sendAnexo(anexo);
      toast.success("Anexo enviado");
      setAttachOpen(false);
    } catch (e: any) {
      toast.error(e.message ?? "Erro ao enviar anexo");
    } finally {
      setSendingAttachmentId(null);
    }
  };

  const handleRefreshProfile = async () => {
    if (!contactId || refreshingProfile) return;
    setRefreshingProfile(true);
    try {
      const { error } = await supabase.functions.invoke(
        "crm-refresh-contact-profile",
        { body: { contact_id: contactId } },
      );
      if (error) throw error;
      toast.success("Dados atualizados");
      qc.invalidateQueries({ queryKey: ["crm_contact", contactId] });
    } catch (e: any) {
      toast.error(e.message ?? "Erro ao atualizar perfil");
    } finally {
      setRefreshingProfile(false);
    }
  };

  const handleDeleteMessage = async (messageId: string) => {
    try {
      const { data, error } = await supabase.functions.invoke("evolution-delete-message", {
        body: { message_id: messageId },
      });
      if (error) throw error;
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
      toast.success(
        (data as any)?.whatsapp_deleted
          ? "Mensagem apagada no WhatsApp e no sistema"
          : "Mensagem removida do sistema",
      );
    } catch (e: any) {
      toast.error(e.message ?? "Erro ao apagar mensagem");
    } finally {
      setDeleteMsgId(null);
    }
  };

  if (isLoading) {
    return (
      <div className="p-6">
        <div className="h-32 rounded-lg bg-muted animate-pulse" />
      </div>
    );
  }

  if (!contato) {
    return (
      <div className="p-6">
        <Button asChild variant="ghost" size="sm" className="mb-4">
          <Link to="/crm">
            <ArrowLeft className="h-4 w-4 mr-2" /> Voltar
          </Link>
        </Button>
        <p className="text-muted-foreground">Contato não encontrado.</p>
      </div>
    );
  }

  const initials = initialsOf(contato.nome, contato.telefone ?? "?");
  const displayName = contato.nome || contato.telefone || "Sem nome";
  const origem = contato.origem ?? "outro";
  const pushName = (contato as any).push_name as string | null;
  const avatarUrl = (contato as any).avatar_url as string | null;
  const isCustomer = !!customerInfo?.isCustomer;
  const cliente = customerInfo?.cliente;

  return (
    <div className="flex flex-col md:flex-row h-[calc(100dvh-92px)] md:h-[calc(100dvh-96px)] overflow-hidden">
      {/* Left panel */}
      <aside className="md:w-[35%] md:max-w-md min-h-0 border-b md:border-b-0 md:border-r bg-card overflow-y-auto">
        <div className="p-4 space-y-4">
          <Button asChild variant="ghost" size="sm" className="-ml-2">
            <Link to="/crm">
              <ArrowLeft className="h-4 w-4 mr-2" /> Voltar
            </Link>
          </Button>

          {/* No celular, o cabeçalho do chat logo abaixo já repete
              avatar/nome/telefone — então aqui mostramos só um resumo
              compacto por padrão (ver botão abaixo), pra sobrar altura de
              verdade pro chat. No computador esse resumo nem aparece, já
              que o perfil completo abaixo já fica sempre visível. */}
          <div className="flex md:hidden items-center gap-2.5">
            <Avatar className="h-9 w-9 shrink-0">
              {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
              <AvatarFallback className="text-xs">{initials}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">{displayName}</p>
              <p className="text-xs text-muted-foreground">{contato.telefone}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setPerfilExpandido((v) => !v)}
            className="md:hidden flex w-full items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground py-1"
          >
            {perfilExpandido ? "Ocultar perfil completo" : "Ver perfil completo"}
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${perfilExpandido ? "rotate-180" : ""}`} />
          </button>

          <div className={`${perfilExpandido ? "block" : "hidden"} md:block space-y-4`}>
          <div className="flex flex-col items-center text-center gap-3 pb-4 border-b">
            <Avatar className="h-20 w-20">
              {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
              <AvatarFallback className="bg-primary/10 text-primary font-semibold text-2xl">
                {initials}
              </AvatarFallback>
            </Avatar>

            {editingName ? (
              <div className="flex items-center gap-1 w-full">
                <Input
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  className="h-8"
                  autoFocus
                />
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  onClick={() => {
                    const v = nameDraft.trim();
                    if (v && v !== contato.nome) {
                      updateContact.mutate(
                        { nome: v },
                        { onSuccess: () => toast.success("Nome atualizado") },
                      );
                    }
                    setEditingName(false);
                  }}
                >
                  <Check className="h-4 w-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  onClick={() => {
                    setNameDraft(contato.nome ?? "");
                    setEditingName(false);
                  }}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setEditingName(true)}
                className="group inline-flex items-center gap-1.5 hover:text-primary"
              >
                <h1 className="text-lg font-semibold">{displayName}</h1>
                <Pencil className="h-3.5 w-3.5 opacity-0 group-hover:opacity-100" />
              </button>
            )}

            {pushName && !contato.nome && (
              <button
                type="button"
                onClick={() =>
                  updateContact.mutate(
                    { nome: pushName },
                    { onSuccess: () => toast.success("Nome salvo") },
                  )
                }
                className="text-xs inline-flex items-center gap-1.5 text-primary hover:underline"
              >
                <UserPlus className="h-3 w-3" />
                Salvar “{pushName}” como nome
              </button>
            )}

            <p className="text-sm text-muted-foreground">{contato.telefone}</p>
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <Badge
                variant="outline"
                className={
                  isCustomer
                    ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                    : "bg-slate-100 text-slate-700 border-slate-200"
                }
              >
                {isCustomer ? "Cliente" : "Lead"}
              </Badge>
              <Badge variant="outline" className={ORIGEM_CLASS[origem] ?? ""}>
                {ORIGEM_LABEL[origem] ?? origem}
              </Badge>
              {Array.isArray((contato as any).tags) &&
                (contato as any).tags.map((tag: string) => (
                  <Badge
                    key={tag}
                    variant="outline"
                    className={
                      tag.startsWith("Pagamento Confirmado")
                        ? "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/30"
                        : tag.startsWith("Pagamento Pendente")
                        ? "bg-orange-500/10 text-orange-700 dark:text-orange-400 border-orange-500/30"
                        : ""
                    }
                  >
                    {tag}
                  </Badge>
                ))}
            </div>

            {(contato as any).pedido_confirmado_at && (
              <div className="w-full rounded-md border border-blue-300 bg-blue-50 dark:bg-blue-950/30 dark:border-blue-800 text-left text-xs p-2.5 space-y-0.5">
                <p className="font-medium inline-flex items-center gap-1.5 text-blue-900 dark:text-blue-300">
                  <Banknote className="h-3.5 w-3.5" />
                  Pagamento confirmado
                </p>
                <p className="text-muted-foreground">
                  Pedido #{(contato as any).pedido_numero}
                  {typeof (contato as any).pedido_valor === "number" &&
                    ` · ${currency(Number((contato as any).pedido_valor))}`}
                </p>
              </div>
            )}

            <Button
              variant="ghost"
              size="sm"
              onClick={handleRefreshProfile}
              disabled={refreshingProfile}
              className="text-xs h-7"
            >
              <RefreshCw className={`h-3 w-3 mr-1.5 ${refreshingProfile ? "animate-spin" : ""}`} />
              Atualizar do WhatsApp
            </Button>

            {isCustomer && cliente && (
              <div className="w-full rounded-md border bg-emerald-50 dark:bg-emerald-950/30 text-left text-xs p-2 space-y-0.5">
                <p className="font-medium inline-flex items-center gap-1.5 text-emerald-900 dark:text-emerald-300">
                  <UserCheck className="h-3.5 w-3.5" />
                  Cliente cadastrado
                </p>
                <p className="text-muted-foreground">
                  {cliente.total_pedidos ?? 0} pedido(s) · {currency(Number(cliente.total_gasto ?? 0))}
                </p>
                <Link
                  to={`/clientes/${cliente.id}`}
                  className="text-primary underline"
                >
                  Abrir ficha do cliente
                </Link>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">Status</label>
            <Select
              value={contato.status ?? "novo"}
              onValueChange={(v) =>
                updateContact.mutate(
                  { status: v },
                  { onSuccess: () => toast.success("Status atualizado") },
                )
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Collapsible open={pedidosOpen} onOpenChange={setPedidosOpen}>
            <CollapsibleTrigger className="flex w-full items-center justify-between rounded-md bg-muted/40 px-3 py-2 text-sm font-medium hover:bg-muted">
              <span className="inline-flex items-center gap-2">
                <Package className="h-4 w-4" /> Pedidos Vinculados
                {pedidos && (
                  <Badge variant="secondary" className="h-5">
                    {pedidos.length}
                  </Badge>
                )}
              </span>
              <ChevronDown
                className={`h-4 w-4 transition-transform ${pedidosOpen ? "rotate-180" : ""}`}
              />
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-2">
              {!pedidos || pedidos.length === 0 ? (
                <p className="text-xs text-muted-foreground px-1 py-2">
                  Nenhum pedido vinculado.
                </p>
              ) : (
                <div className="divide-y">
                  {pedidos.map((p) => (
                    <div key={p.id} className="py-2">
                      <button
                        type="button"
                        onClick={() => setPedidoModalId(p.id)}
                        className="w-full flex items-center justify-between text-sm text-left hover:bg-muted/40 rounded-md px-2 -mx-2 py-1 transition-colors"
                      >
                        <div className="flex flex-col min-w-0">
                          <span className="font-medium truncate">#{p.numero_pedido}</span>
                          <span className="text-xs text-muted-foreground">
                            {p.data_pedido
                              ? format(new Date(p.data_pedido), "dd/MM/yyyy", {
                                  locale: ptBR,
                                })
                              : "—"}
                          </span>
                        </div>
                        <span className="font-semibold text-sm">
                          {currency(p.valor_bruto)}
                        </span>
                      </button>
                      {(p as any).observacoes_pedido && (
                        <div className="mt-1 rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 px-2 py-1.5">
                          <p className="text-[11px] font-medium text-amber-900 dark:text-amber-300 mb-0.5">
                            Observação do cliente
                          </p>
                          <p className="text-xs text-amber-950 dark:text-amber-200 whitespace-pre-wrap">
                            {(p as any).observacoes_pedido}
                          </p>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CollapsibleContent>
          </Collapsible>

          <div className="space-y-2">
            <label className="text-xs font-medium text-muted-foreground inline-flex items-center gap-1.5">
              <StickyNote className="h-3.5 w-3.5" /> Anotações
            </label>
            <Textarea
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              placeholder="Observações sobre este contato..."
              rows={5}
            />
            <div className="flex justify-end">
              <Button
                size="sm"
                onClick={() =>
                  updateContact.mutate(
                    { notas },
                    { onSuccess: () => toast.success("Anotações salvas") },
                  )
                }
                disabled={updateContact.isPending || notas === (contato.notas ?? "")}
              >
                Salvar
              </Button>
            </div>
          </div>
          </div>
        </div>
      </aside>

      {/* Right panel */}
      <section className="flex-1 flex flex-col min-w-0 min-h-0 bg-muted/20">
        <header className="sticky top-0 z-10 px-3 md:px-6 py-2.5 md:py-3 border-b bg-card flex flex-wrap items-center justify-between gap-y-2 gap-x-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar className="h-9 w-9 shrink-0">
              {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
              <AvatarFallback className="text-xs">{initials}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <h2 className="font-semibold truncate">{displayName}</h2>
              <p className="text-xs text-muted-foreground">{contato.telefone}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 md:gap-3 flex-wrap justify-end">
            <Badge
              variant="outline"
              className={
                isCustomer
                  ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                  : "bg-slate-100 text-slate-700 border-slate-200"
              }
            >
              {isCustomer ? "Cliente" : "Lead"}
            </Badge>
            <Badge variant="outline">
              {STATUS_LABEL[contato.status ?? "novo"] ?? contato.status}
            </Badge>
            <Button
              variant="outline"
              size="sm"
              onClick={handleImportHistory}
              disabled={importing}
            >
              <Download className="h-3.5 w-3.5 md:mr-1.5" />
              <span className="hidden md:inline">{importing ? "Importando..." : "Importar histórico"}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleGenerateSuggestion}
              disabled={generatingSuggestion}
            >
              <Sparkles className="h-3.5 w-3.5 md:mr-1.5" />
              <span className="hidden md:inline">{generatingSuggestion ? "Gerando..." : "Gerar sugestão agora"}</span>
            </Button>
            <div className="flex items-center gap-1.5 rounded-md border px-2 py-1.5 md:px-2.5">
              <Bot className={`h-3.5 w-3.5 ${contato.ai_enabled ? "text-primary" : "text-muted-foreground"}`} />
              <label htmlFor="ai-toggle" className="hidden md:inline text-xs font-medium cursor-pointer select-none">
                Respostas por IA
              </label>
              <Switch
                id="ai-toggle"
                checked={contato.ai_enabled ?? true}
                onCheckedChange={(v) =>
                  updateContact.mutate(
                    { ai_enabled: v },
                    {
                      onSuccess: () =>
                        toast.success(v ? "IA reativada para este contato" : "IA desativada — você assumiu a conversa"),
                    },
                  )
                }
              />
            </div>
            {isAdmin && (
              <div
                className={`flex items-center gap-1.5 rounded-md border px-2 py-1.5 md:px-2.5 ${
                  (contato as any).ai_auto_send ? "border-destructive/50 bg-destructive/5" : ""
                }`}
              >
                <Zap
                  className={`h-3.5 w-3.5 ${(contato as any).ai_auto_send ? "text-destructive" : "text-muted-foreground"}`}
                />
                <label htmlFor="ai-autosend-toggle" className="hidden md:inline text-xs font-medium cursor-pointer select-none">
                  Atendimento automático (teste)
                </label>
                <Switch
                  id="ai-autosend-toggle"
                  checked={(contato as any).ai_auto_send ?? false}
                  onCheckedChange={(v) => {
                    if (v) {
                      setConfirmAutoSendOpen(true);
                    } else {
                      updateContact.mutate(
                        { ai_auto_send: false },
                        { onSuccess: () => toast.success("Atendimento automático desligado — voltou ao modo sugestão") },
                      );
                    }
                  }}
                />
              </div>
            )}
          </div>
        </header>

        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto p-4 md:p-6 space-y-3"
        >
          {messages.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-10">
              Nenhuma mensagem ainda.
            </p>
          ) : (
            messages.map((m) => {
              const enviada = m.direcao === "enviada";
              const mediaType = m.media_type as string | null;
              const mediaUrl = m.media_url as string | null;
              const caption = m.caption as string | null;
              const filename = m.media_filename as string | null;
              const legacyMedia =
                !mediaType && m.conteudo === "[mídia]";
              const textBody = caption || (mediaType ? "" : m.conteudo) || "";
              return (
                <div
                  key={m.id}
                  className={`group/msg flex ${enviada ? "justify-end" : "justify-start"}`}
                >
                  {enviada && (
                    <div className="self-center mr-1 opacity-0 group-hover/msg:opacity-100 transition-opacity">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-7 w-7">
                            <MoreVertical className="h-3.5 w-3.5" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            className="text-destructive focus:text-destructive"
                            onClick={() => setDeleteMsgId(m.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5 mr-2" />
                            Apagar mensagem
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}
                  <div
                    className={`relative max-w-[75%] rounded-2xl px-3.5 py-2 shadow-sm ${
                      enviada
                        ? "bg-[#075E54] text-white rounded-br-sm"
                        : "bg-white border rounded-bl-sm"
                    }`}
                  >
                    {mediaUrl && (mediaType === "image" || mediaType === "sticker") && (
                      <a href={mediaUrl} target="_blank" rel="noreferrer" className="block mb-1">
                        <img
                          src={mediaUrl}
                          alt={filename || "imagem"}
                          loading="lazy"
                          className="rounded-lg max-h-64 object-cover"
                        />
                      </a>
                    )}
                    {mediaUrl && mediaType === "video" && (
                      <video
                        src={mediaUrl}
                        controls
                        className="rounded-lg max-h-64 mb-1"
                      />
                    )}
                    {mediaUrl && mediaType === "audio" && (
                      <div className="mb-1 space-y-1">
                        <audio src={mediaUrl} controls className="w-full" />
                        <button
                          type="button"
                          onClick={() => handleTranscribe(m.id)}
                          disabled={transcribingId === m.id || !!m.transcription}
                          className={`text-[11px] inline-flex items-center gap-1 underline ${enviada ? "text-white/90" : "text-primary"} disabled:opacity-60`}
                        >
                          <FileText className="h-3 w-3" />
                          {m.transcription
                            ? "Transcrito"
                            : transcribingId === m.id
                            ? "Transcrevendo..."
                            : "Transcrever áudio"}
                        </button>
                        {m.transcription && (
                          <p className={`text-xs italic whitespace-pre-wrap ${enviada ? "text-white/90" : "text-muted-foreground"}`}>
                            "{m.transcription}"
                          </p>
                        )}
                      </div>
                    )}
                    {mediaUrl && mediaType === "document" && (
                      <a
                        href={mediaUrl}
                        download={filename || true}
                        target="_blank"
                        rel="noreferrer"
                        className={`inline-flex items-center gap-2 underline mb-1 ${enviada ? "text-white" : "text-primary"}`}
                      >
                        <Download className="h-4 w-4" />
                        {filename || "Baixar documento"}
                      </a>
                    )}
                    {mediaType && !mediaUrl && (
                      <div className="mb-1 space-y-1">
                        <p className={`text-xs italic ${enviada ? "text-white/80" : "text-muted-foreground"}`}>
                          [{mediaType}] mídia indisponível
                        </p>
                        <button
                          type="button"
                          onClick={() => handleReprocessMedia(m.id)}
                          disabled={reprocessingId === m.id}
                          className={`text-[11px] inline-flex items-center gap-1 underline ${enviada ? "text-white/90" : "text-primary"} disabled:opacity-60`}
                        >
                          <RefreshCw className={`h-3 w-3 ${reprocessingId === m.id ? "animate-spin" : ""}`} />
                          {reprocessingId === m.id ? "Buscando..." : "Recuperar mídia"}
                        </button>
                      </div>
                    )}
                    {legacyMedia && (
                      <div className="mb-1 space-y-1">
                        <p className={`text-xs italic ${enviada ? "text-white/80" : "text-muted-foreground"}`}>
                          [mídia antiga não armazenada]
                        </p>
                        {m.evolution_message_id && (
                          <button
                            type="button"
                            onClick={() => handleReprocessMedia(m.id)}
                            disabled={reprocessingId === m.id}
                            className={`text-[11px] inline-flex items-center gap-1 underline ${enviada ? "text-white/90" : "text-primary"} disabled:opacity-60`}
                          >
                            <RefreshCw className={`h-3 w-3 ${reprocessingId === m.id ? "animate-spin" : ""}`} />
                            {reprocessingId === m.id ? "Buscando..." : "Recuperar mídia"}
                          </button>
                        )}
                      </div>
                    )}
                    {textBody && !legacyMedia && (
                      <p className="whitespace-pre-wrap text-sm leading-relaxed">
                        {textBody}
                      </p>
                    )}
                    <div
                      className={`flex items-center gap-1.5 mt-1 ${
                        enviada ? "justify-end" : "justify-between"
                      }`}
                    >
                      {m.is_ai_generated && (
                        <span
                          className={`inline-flex items-center gap-0.5 text-[10px] ${
                            enviada ? "text-white/70" : "text-muted-foreground"
                          }`}
                        >
                          <Bot className="h-2.5 w-2.5" /> IA
                        </span>
                      )}
                      <p
                        className={`text-[10px] ${
                          enviada ? "text-white/70" : "text-muted-foreground"
                        }`}
                      >
                        {format(new Date(m.created_at), "dd/MM HH:mm", { locale: ptBR })}
                      </p>
                    </div>
                  </div>
                  {!enviada && (
                    <div className="self-center ml-1 opacity-0 group-hover/msg:opacity-100 transition-opacity">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-7 w-7">
                            <MoreVertical className="h-3.5 w-3.5" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start">
                          <DropdownMenuItem
                            className="text-destructive focus:text-destructive"
                            onClick={() => setDeleteMsgId(m.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5 mr-2" />
                            Apagar mensagem
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}
                </div>
              );
            })
          )}

          {Array.isArray(contato.ai_suggestion) && contato.ai_suggestion.length > 0 && (
          <div className={`rounded-lg border border-primary/30 bg-primary/5 ${suggestionCollapsed ? "p-2" : "p-3 space-y-2"}`}>
            <button
              type="button"
              onClick={() => setSuggestionCollapsed((v) => !v)}
              className="flex items-center gap-1.5 text-xs font-medium text-primary w-full"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="flex-1 text-left">
                Sugestão pronta para enviar
                {suggestionCollapsed && (
                  <span className="text-muted-foreground font-normal">
                    {" "}
                    ({(contato.ai_suggestion as string[]).length} mensagem
                    {(contato.ai_suggestion as string[]).length > 1 ? "ns" : ""})
                  </span>
                )}
              </span>
              <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform ${suggestionCollapsed ? "-rotate-90" : ""}`} />
            </button>
            {!suggestionCollapsed && (
              <>
            <div className="space-y-1.5">
              {(contato.ai_suggestion as string[]).map((m, i) => (
                <label
                  key={i}
                  className="flex items-start gap-2 text-sm bg-background rounded-md px-2.5 py-1.5 border cursor-pointer"
                >
                  <Checkbox
                    className="mt-0.5"
                    checked={suggestionSelected[i] ?? true}
                    onCheckedChange={(v) =>
                      setSuggestionSelected((prev) => {
                        const next = [...prev];
                        next[i] = v === true;
                        return next;
                      })
                    }
                  />
                  <span className={suggestionSelected[i] === false ? "line-through text-muted-foreground" : ""}>
                    {m}
                  </span>
                </label>
              ))}
            </div>

            {suggestionAnexo && (
              <div className="flex items-center gap-2 text-sm bg-background rounded-md px-2.5 py-1.5 border">
                <Paperclip className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <span className="flex-1 truncate">
                  Anexo: <span className="font-medium">{suggestionAnexo.titulo}</span>
                </span>
              </div>
            )}

            <div className="space-y-1.5 pt-1 border-t border-primary/20">
              <Textarea
                value={suggestionFeedback}
                onChange={(e) => setSuggestionFeedback(e.target.value)}
                placeholder="Algo errado? Diga o que corrigir (ex: não fale de bordado se não perguntarem)..."
                rows={2}
                className="text-xs bg-background"
              />
              <div className="flex items-center gap-1.5">
                <Checkbox
                  id="save-rule"
                  checked={saveFeedbackAsRule}
                  onCheckedChange={(v) => setSaveFeedbackAsRule(v === true)}
                />
                <label htmlFor="save-rule" className="text-xs text-muted-foreground cursor-pointer select-none">
                  Salvar como regra permanente (vale para todas as conversas) — desmarque se for algo só dessa conversa
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 flex-wrap">
              <Button variant="ghost" size="sm" onClick={handleDiscardSuggestion}>
                Descartar
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleRegenerateWithFeedback}
                disabled={!suggestionFeedback.trim() || regeneratingSuggestion}
              >
                {regeneratingSuggestion ? "Regenerando..." : "Regenerar com feedback"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  handleEditSuggestion(
                    (contato.ai_suggestion as string[]).filter((_, i) => suggestionSelected[i] ?? true),
                  )
                }
              >
                Editar
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  handleApproveAndSend(
                    (contato.ai_suggestion as string[]).filter((_, i) => suggestionSelected[i] ?? true),
                  )
                }
                disabled={
                  approvingSuggestion ||
                  (contato.ai_suggestion as string[]).every((_, i) => suggestionSelected[i] === false)
                }
              >
                {approvingSuggestion ? "Enviando..." : "Aprovar e Enviar"}
              </Button>
            </div>
              </>
            )}
          </div>
        )}
        </div>

        <div className="border-t bg-card p-3 md:p-4 shrink-0">
          {recording ? (
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => stopRecording(true)}
                className="shrink-0 text-destructive"
                aria-label="Cancelar gravação"
              >
                <Trash2 className="h-5 w-5" />
              </Button>
              <div className="flex-1 flex items-center gap-2 rounded-md bg-muted px-3 py-2">
                <span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse" />
                <span className="text-sm font-mono">
                  {String(Math.floor(recordingSeconds / 60)).padStart(2, "0")}:
                  {String(recordingSeconds % 60).padStart(2, "0")}
                </span>
                <span className="text-xs text-muted-foreground ml-2">Gravando áudio...</span>
              </div>
              <Button
                onClick={() => stopRecording(false)}
                className="shrink-0"
                aria-label="Enviar áudio"
              >
                <Send className="h-4 w-4 mr-2" />
                Enviar
              </Button>
            </div>
          ) : (
            <>
              {pendingFile && (
                <div className="mb-2 flex items-start gap-2 rounded-md border bg-muted/40 p-2">
                  {pendingPreviewUrl ? (
                    <img src={pendingPreviewUrl} alt={pendingFile.name} className="h-16 w-16 rounded-md object-cover shrink-0" />
                  ) : (
                    <div className="h-16 w-16 rounded-md bg-muted flex items-center justify-center shrink-0">
                      <FileText className="h-5 w-5 text-muted-foreground" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium truncate">{pendingFile.name}</p>
                    <p className="text-[11px] text-muted-foreground">Digite uma legenda (opcional) e envie</p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 shrink-0"
                    onClick={clearPendingFile}
                    aria-label="Remover arquivo"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={handleFileInputChange}
              />
              <div className="flex items-end gap-2">
                <Button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={sendingAudio}
                  variant="secondary"
                  size="icon"
                  className="shrink-0 h-10 w-10"
                  aria-label="Enviar foto ou arquivo do dispositivo"
                >
                  <ImagePlus className="h-5 w-5" />
                </Button>
                <Button
                  onClick={() => setAttachOpen(true)}
                  disabled={sendingAudio}
                  variant="secondary"
                  size="icon"
                  className="shrink-0 h-10 w-10"
                  aria-label="Anexar da biblioteca"
                >
                  <Paperclip className="h-5 w-5" />
                </Button>
                <Textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  onPaste={handlePaste}
                  placeholder={pendingFile ? "Legenda (opcional)..." : "Digite uma mensagem..."}
                  rows={1}
                  className="resize-none min-h-[40px] max-h-40"
                  disabled={sendingAudio}
                />
                {draft.trim() || pendingFile ? (
                  <Button
                    onClick={handleSend}
                    disabled={sending || (!draft.trim() && !pendingFile)}
                    className="shrink-0"
                  >
                    <Send className="h-4 w-4 mr-2" />
                    {sending ? "Enviando..." : "Enviar"}
                  </Button>
                ) : (
                  <Button
                    onClick={startRecording}
                    disabled={sendingAudio}
                    variant="secondary"
                    size="icon"
                    className="shrink-0 h-10 w-10"
                    aria-label="Gravar áudio"
                  >
                    <Mic className="h-5 w-5" />
                  </Button>
                )}
              </div>
              <p className="text-[10px] text-muted-foreground mt-1.5">
                {sendingAudio ? "Enviando áudio..." : "Ctrl+Enter para enviar · Ctrl+V para colar imagem · clipe para anexar foto/arquivo do dispositivo"}
              </p>
            </>
          )}
        </div>
      </section>

      <PedidoQuickViewDialog
        pedidoId={pedidoModalId}
        open={!!pedidoModalId}
        onOpenChange={(v) => !v && setPedidoModalId(null)}
      />

      <Dialog open={attachOpen} onOpenChange={setAttachOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Enviar da biblioteca de anexos</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 max-h-[60vh] overflow-y-auto">
            {!attachments || attachments.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">
                Nenhum anexo cadastrado.{" "}
                <Link to="/crm/anexos" className="text-primary underline">
                  Adicionar na Biblioteca de Anexos
                </Link>
              </p>
            ) : (
              attachments.map((a: any) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => handleSendAttachment(a)}
                  disabled={!!sendingAttachmentId}
                  className="w-full flex items-center gap-3 rounded-md border p-2.5 text-left hover:bg-muted/50 transition-colors disabled:opacity-60"
                >
                  {a.file_mime?.startsWith("image/") ? (
                    <img src={a.file_url} alt={a.titulo} className="h-10 w-10 rounded-md object-cover shrink-0" />
                  ) : (
                    <div className="h-10 w-10 rounded-md bg-muted flex items-center justify-center shrink-0">
                      <FileText className="h-4 w-4 text-muted-foreground" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{a.titulo}</p>
                    {a.categoria && <p className="text-xs text-muted-foreground truncate">{a.categoria}</p>}
                  </div>
                  {sendingAttachmentId === a.id && (
                    <span className="text-xs text-muted-foreground shrink-0">Enviando...</span>
                  )}
                </button>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!deleteMsgId}
        onOpenChange={(v) => !v && setDeleteMsgId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apagar mensagem?</AlertDialogTitle>
            <AlertDialogDescription>
              {messages.find((m) => m.id === deleteMsgId)?.direcao === "enviada"
                ? "A mensagem será apagada para todos no WhatsApp (se ainda estiver dentro do prazo do WhatsApp) e removida do sistema."
                : "Mensagens recebidas não podem ser apagadas no WhatsApp de quem enviou — esta ação só remove a mensagem do CRM."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteMsgId && handleDeleteMessage(deleteMsgId)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Apagar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmAutoSendOpen} onOpenChange={setConfirmAutoSendOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Ligar atendimento 100% automático?</AlertDialogTitle>
            <AlertDialogDescription>
              A partir de agora, a Sofia vai responder e <strong>enviar as mensagens sozinha</strong> pra
              esse contato, sem você aprovar antes. Isso é diferente do resto do sistema, onde toda
              resposta da IA fica como sugestão esperando aprovação. Use só em números de teste — você
              pode desligar a qualquer momento nesse mesmo switch.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                updateContact.mutate(
                  { ai_auto_send: true },
                  {
                    onSuccess: () =>
                      toast.success("Atendimento automático ligado — a IA vai enviar sozinha pra este contato"),
                  },
                )
              }
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Ligar mesmo assim
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

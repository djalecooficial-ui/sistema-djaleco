-- Usada pela varredura geral (edge function crm-bulk-sweep): lista os
-- contatos com IA ligada, fora de uma etapa final do funil, cuja última
-- mensagem foi do cliente (ainda sem resposta da loja) — tanto no quadro
-- WhatsApp quanto no de Pedidos do Site.
CREATE OR REPLACE FUNCTION public.crm_contacts_aguardando_resposta()
RETURNS TABLE(contact_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.id
  FROM crm_contacts c
  WHERE c.ai_enabled = true
    AND c.status NOT IN ('vendido', 'nao_vendido', 'encerrado')
    AND (
      SELECT m.direcao
      FROM crm_messages m
      WHERE m.contact_id = c.id
      ORDER BY m.created_at DESC
      LIMIT 1
    ) = 'recebida';
$$;

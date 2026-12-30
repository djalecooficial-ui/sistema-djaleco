-- Até agora, abrir uma conversa no CRM já zerava unread_count (marcar como
-- lido ao visualizar), e o Kanban mostra contatos com unread_count = 0 no
-- final da coluna, abaixo de todos os que ainda têm unread_count > 0 —
-- então só de abrir e não responder, o card já sumia pro final da fila,
-- mesmo sem a equipe ter respondido de fato. Agora unread_count só zera
-- quando a loja realmente responde (mensagem enviada), nunca só por abrir.
CREATE OR REPLACE FUNCTION public.crm_messages_after_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.direcao = 'recebida' THEN
    UPDATE public.crm_contacts
       SET last_message_at = NEW.created_at,
           last_message_preview = LEFT(NEW.conteudo, 120),
           unread_count = unread_count + 1,
           status = CASE WHEN status = 'resolvido' THEN 'novo' ELSE status END,
           updated_at = now()
     WHERE id = NEW.contact_id;
  ELSE
    UPDATE public.crm_contacts
       SET last_message_at = NEW.created_at,
           last_message_preview = LEFT(NEW.conteudo, 120),
           unread_count = 0,
           updated_at = now()
     WHERE id = NEW.contact_id;
  END IF;
  RETURN NEW;
END;
$$;

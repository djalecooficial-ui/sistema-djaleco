-- Histórico do chat com o agente "Gerente de Vendas" — thread único da loja
-- (não é por contato/cliente, é uso interno da equipe).
CREATE TABLE public.sales_manager_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.sales_manager_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can view sales_manager_messages"
ON public.sales_manager_messages FOR SELECT TO authenticated USING (true);

CREATE POLICY "Authenticated users can insert sales_manager_messages"
ON public.sales_manager_messages FOR INSERT TO authenticated WITH CHECK (true);

CREATE POLICY "Authenticated users can delete sales_manager_messages"
ON public.sales_manager_messages FOR DELETE TO authenticated USING (true);

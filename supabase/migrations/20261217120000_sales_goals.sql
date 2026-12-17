-- Meta mensal de vendas no nível da loja (não por vendedor), usada pelo
-- agente "Gerente de Vendas" pra calcular % atingido e projeção de fechamento.
CREATE TABLE public.sales_goals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mes DATE NOT NULL UNIQUE,
  meta_faturamento NUMERIC NOT NULL,
  meta_pedidos INTEGER,
  notas TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.sales_goals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can view sales_goals"
ON public.sales_goals FOR SELECT TO authenticated USING (true);

CREATE POLICY "Admins manage sales_goals"
ON public.sales_goals FOR ALL TO authenticated
USING (public.has_role(auth.uid(), 'admin'))
WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Mesmo padrão de crm_contacts: qualquer usuário autenticado também pode
-- criar/editar (ex: o agente Gerente de Vendas gravando uma meta sugerida).
CREATE POLICY "Authenticated users can upsert sales_goals"
ON public.sales_goals FOR INSERT TO authenticated WITH CHECK (true);

CREATE POLICY "Authenticated users can update sales_goals"
ON public.sales_goals FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

CREATE TRIGGER update_sales_goals_updated_at
BEFORE UPDATE ON public.sales_goals
FOR EACH ROW EXECUTE FUNCTION public.update_crm_contacts_updated_at();

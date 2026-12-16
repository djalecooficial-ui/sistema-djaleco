-- O bucket crm-media é público mas, ao contrário de crm-attachments e
-- product-images, nunca ganhou a política de leitura pública no RLS de
-- storage.objects — só tinha INSERT/UPDATE/DELETE para authenticated.
-- Sem ela, nada confirma que o storage realmente serve esses arquivos
-- (preview no app, e o fetch que a Evolution API faz na media_url para
-- repassar pro WhatsApp) de forma consistente com os outros buckets.
CREATE POLICY "Public can read crm-media"
ON storage.objects FOR SELECT TO public
USING (bucket_id = 'crm-media');

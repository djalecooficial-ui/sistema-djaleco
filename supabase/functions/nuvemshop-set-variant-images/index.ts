import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

interface ImageInput {
  color: string;
  attachment: string; // base64
  filename: string;
}

interface Input {
  product_id: number;
  images: ImageInput[];
  cover_color?: string; // se informado, essa cor vira a foto principal (position 1)
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const authClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: userError } = await authClient.auth.getUser();
    if (userError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const storeId = Deno.env.get("NUVEMSHOP_STORE_ID");
    const accessToken = Deno.env.get("NUVEMSHOP_ACCESS_TOKEN");
    if (!storeId || !accessToken) throw new Error("Missing Nuvemshop credentials");

    const baseUrl = `https://api.nuvemshop.com.br/v1/${storeId}`;
    const headers = {
      Authentication: `bearer ${accessToken}`,
      "User-Agent": "Djaleco App (contato@djaleco.com.br)",
      "Content-Type": "application/json",
    };

    const input: Input = await req.json();
    if (!input.product_id || !input.images?.length) {
      return new Response(JSON.stringify({ error: "product_id e images são obrigatórios" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 1) Sobe cada foto nova (sem vincular a nenhuma variante ainda)
    const colorToImageId: Record<string, number> = {};
    for (const img of input.images) {
      const imgRes = await fetch(`${baseUrl}/products/${input.product_id}/images`, {
        method: "POST",
        headers,
        body: JSON.stringify({ attachment: img.attachment, filename: img.filename, position: 999 }),
      });
      const imgResult = await imgRes.json();
      if (!imgRes.ok) {
        return new Response(JSON.stringify({ error: `Erro ao enviar foto da cor "${img.color}": ${JSON.stringify(imgResult)}` }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      colorToImageId[img.color.trim().toLowerCase()] = imgResult.id;
    }

    // 2) Lê as variantes existentes (com paginação correta) pra não perder nenhuma no PUT
    const varRes = await fetch(`${baseUrl}/products/${input.product_id}/variants?per_page=200`, { headers });
    const existentes = await varRes.json();
    if (!Array.isArray(existentes) || existentes.length === 0) {
      return new Response(JSON.stringify({ error: "Não foi possível ler as variações existentes", colorToImageId }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 3) Monta o PUT preservando tudo, só trocando image_id das variantes cuja cor bate
    const variantesPayload = existentes.map((v: any) => {
      const valores: string[] = (v.values || []).map((val: any) => (val.pt || val.es || val.en || "").trim().toLowerCase());
      const corDaVariante = valores.find((val: string) => colorToImageId[val] !== undefined);
      return {
        values: v.values,
        price: v.price,
        ...(v.stock_management ? { stock_management: true, stock: v.stock } : { stock_management: false }),
        image_id: corDaVariante ? colorToImageId[corDaVariante] : (v.image_id ?? undefined),
        ...(v.weight ? { weight: v.weight } : {}),
        ...(v.width ? { width: v.width } : {}),
        ...(v.height ? { height: v.height } : {}),
        ...(v.depth ? { depth: v.depth } : {}),
        ...(v.age_group ? { age_group: v.age_group } : {}),
        ...(v.gender ? { gender: v.gender } : {}),
      };
    });

    const putRes = await fetch(`${baseUrl}/products/${input.product_id}/variants`, {
      method: "PUT",
      headers,
      body: JSON.stringify(variantesPayload),
    });
    const putResult = await putRes.json();
    if (!putRes.ok) {
      return new Response(JSON.stringify({ error: `Erro ao vincular as fotos às variantes: ${JSON.stringify(putResult)}`, colorToImageId }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 4) Se pedido, deixa a foto da cor indicada como capa (position 1)
    let coverSet = false;
    if (input.cover_color) {
      const coverImageId = colorToImageId[input.cover_color.trim().toLowerCase()];
      if (coverImageId) {
        const posRes = await fetch(`${baseUrl}/products/${input.product_id}/images/${coverImageId}`, {
          method: "PUT",
          headers,
          body: JSON.stringify({ position: 1 }),
        });
        coverSet = posRes.ok;
      }
    }

    return new Response(
      JSON.stringify({ success: true, colorToImageId, total_variantes: putResult.length, coverSet }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error) {
    console.error("Error:", error);
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

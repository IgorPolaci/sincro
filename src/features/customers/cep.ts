"use server";

import { z } from "zod";
import { UF_LIST, formatCep, onlyDigits, type Uf } from "@/lib/br-documents";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

const viaCepResponseSchema = z.object({
  erro: z.union([z.boolean(), z.literal("true")]).optional(),
  cep: z.string().optional(),
  logradouro: z.string().optional(),
  complemento: z.string().optional(),
  bairro: z.string().optional(),
  localidade: z.string().optional(),
  uf: z.string().optional(),
});

export type CepLookupResult =
  | {
      cep: string;
      street: string;
      complement: string;
      neighborhood: string;
      city: string;
      state: Uf;
      notFound?: false;
      error?: undefined;
    }
  | { notFound: true; error?: undefined }
  | { error: string; notFound?: false };

export async function lookupCep(rawCep: string): Promise<CepLookupResult> {
  const digits = onlyDigits(rawCep);
  if (digits.length !== 8) {
    return { error: "Informe um CEP com 8 dígitos." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: "Sessão inválida." };
  }

  const limit = await rateLimit("cep", user.id, 30, 60);
  if (!limit.allowed) {
    return { error: "Limite de consultas de CEP atingido. Preencha manualmente." };
  }

  try {
    const response = await fetch(`https://viacep.com.br/ws/${digits}/json/`, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });

    if (!response.ok) {
      return { error: "Não foi possível consultar o CEP. Preencha manualmente." };
    }

    const json: unknown = await response.json();
    const parsed = viaCepResponseSchema.safeParse(json);
    if (!parsed.success) {
      return { error: "Resposta de CEP inválida. Preencha manualmente." };
    }

    if (parsed.data.erro) {
      return { notFound: true };
    }

    const stateCandidate = (parsed.data.uf ?? "").trim().toUpperCase();
    const city = (parsed.data.localidade ?? "").trim().slice(0, 80);
    if (!city || !(UF_LIST as readonly string[]).includes(stateCandidate)) {
      return { notFound: true };
    }

    return {
      cep: formatCep(digits),
      street: (parsed.data.logradouro ?? "").trim().slice(0, 160),
      complement: (parsed.data.complemento ?? "").trim().slice(0, 80),
      neighborhood: (parsed.data.bairro ?? "").trim().slice(0, 80),
      city,
      state: stateCandidate as Uf,
    };
  } catch {
    return { error: "Não foi possível consultar o CEP. Preencha manualmente." };
  }
}

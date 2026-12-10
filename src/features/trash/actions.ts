"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { hasAccess } from "@/lib/access";

const restoreSchema = z.object({
  entity: z.enum(["customers", "products", "suppliers", "product_categories", "delivery_zones", "coupons"]),
  id: z.uuid("Registro inválido."),
});

export type TrashActionState = { error?: string; success?: string };

export async function restoreEntity(formData: FormData): Promise<TrashActionState | void> {
  const parsed = restoreSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Registro inválido para restauração." };

  if (!(await hasAccess("settings.manage"))) {
    return { error: "Você não possui permissão para restaurar itens da lixeira." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("restore_deleted_entity", {
    p_entity: parsed.data.entity,
    p_id: parsed.data.id,
  });

  if (error) {
    return { error: error.message || "Não foi possível restaurar o registro." };
  }

  revalidatePath("/configuracoes/lixeira");
  revalidatePath("/produtos");
  revalidatePath("/ecommerce");
  revalidatePath("/ecommerce/produtos");
  revalidatePath("/delivery/configuracoes");
  revalidatePath("/clientes");
  revalidatePath("/fornecedores");
  revalidatePath("/estoque");
  revalidatePath("/vendas/nova");
  revalidatePath("/loja");
  return { success: "Registro restaurado." };
}

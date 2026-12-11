"use server";

import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { hasAccess } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { assertPanelActionAllowed } from "@/lib/public-store";
import { createClient } from "@/lib/supabase/server";

const printSchema = z.object({
  orderId: z.uuid(),
  width: z.union([z.literal(58), z.literal(80)]),
});

export async function registerOrderPrint(input: unknown): Promise<{ error?: string }> {
  const parsed = printSchema.safeParse(input);
  if (!parsed.success) return { error: "Pedido ou formato inválido." };
  if (!(await assertPanelActionAllowed()).ok) return { error: "Acesso negado." };

  const { current } = await getBusinessUnitContext();
  const profile = await requireProfile();
  if (profile.must_change_password || current?.type !== "STORE_DELIVERY" || !(await hasAccess("delivery.view", { businessUnitId: current.id }))) {
    return { error: "Acesso negado." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("register_online_order_print", {
    p_order_id: parsed.data.orderId,
    p_business_unit_id: current.id,
    p_paper_width: parsed.data.width,
  });
  return error || data !== true ? { error: "Não foi possível registrar a impressão. Tente novamente." } : {};
}

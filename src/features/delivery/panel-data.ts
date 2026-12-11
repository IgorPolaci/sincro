import "server-only";

import { cache } from "react";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export const ACTIVE_DELIVERY_ORDER_STATUSES = ["NEW", "CONFIRMED", "PREPARING", "READY", "OUT_FOR_DELIVERY"];

export const getActiveDeliveryOrderCount = cache(async (unitId: string) => {
  const supabase = await createClient();
  const { count, error } = await supabase.from("online_orders")
    .select("id", { count: "exact", head: true })
    .eq("business_unit_id", unitId)
    .in("status", ACTIVE_DELIVERY_ORDER_STATUSES);
  return error ? null : count;
});

const storeStatusSchema = z.object({ is_open: z.boolean(), message: z.string() });

export async function getDeliveryStoreInfo() {
  const supabase = await createClient();
  // There is a single STORE_DELIVERY unit per organization. RLS scopes the slug to the signed-in organization.
  const { data: organization } = await supabase.from("organizations").select("catalog_slug").maybeSingle();
  const slug = organization?.catalog_slug;
  if (!slug) return null;

  const { data } = await supabase.rpc("get_public_store_status", { p_slug: slug });
  const status = storeStatusSchema.safeParse(data);
  return { slug: String(slug), status: status.success ? status.data : null };
}

import "server-only";

import { createClient } from "@/lib/supabase/server";
import { getBrandForUnit, type BrandIdentity } from "@/lib/brand";

export async function getUnitBrand(
  unit: { id: string; type: "TECHNICAL_ASSISTANCE" | "STORE_DELIVERY" },
): Promise<BrandIdentity> {
  if (unit.type !== "STORE_DELIVERY") return getBrandForUnit(unit.type);
  let logoPath: string | null = null;
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("delivery_settings")
      .select("logo_path")
      .eq("business_unit_id", unit.id)
      .maybeSingle();
    logoPath = data?.logo_path ?? null;
    const logo = logoPath
      ? logoPath.startsWith("/")
        ? logoPath
        : supabase.storage.from("storefront-assets").getPublicUrl(logoPath).data.publicUrl
      : null;
    return getBrandForUnit(unit.type, logo);
  } catch {
    return getBrandForUnit(unit.type);
  }
}

import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { normalizeBrandName } from "@/lib/brand";
import { assertPublicStoreAccess } from "@/lib/public-store";
import { Storefront } from "@/features/delivery/storefront";

type StorefrontProps = Parameters<typeof Storefront>[0];
type Catalog = {
  store: StorefrontProps["store"];
  products: StorefrontProps["products"];
  categories: StorefrontProps["categories"];
  zones: StorefrontProps["zones"];
};

export async function renderPublicStorefront(slug: string) {
  const access = await assertPublicStoreAccess(slug);
  if (!access.ok) {
    notFound();
  }

  const supabase = await createClient();
  const [{ data, error }, { data: status }, { data: suggestions }] = await Promise.all([
    supabase.rpc("get_public_catalog", { p_slug: access.slug }),
    supabase.rpc("get_public_store_status", { p_slug: access.slug }),
    supabase.rpc("get_public_store_suggestions", { p_slug: access.slug }),
  ]);

  if (error || !data) {
    notFound();
  }

  const catalog = data as Catalog;
  const normalizedCatalog: Catalog = {
    ...catalog,
    store: {
      ...catalog.store,
      name: normalizeBrandName(catalog.store.name),
    },
  };
  const publicStatus = status as StorefrontProps["status"] | null;

  return (
    <Storefront
      {...normalizedCatalog}
      status={publicStatus ?? { is_open: false, message: "Loja fechada" }}
      suggestions={(suggestions ?? []) as StorefrontProps["suggestions"]}
    />
  );
}

import { redirect } from "next/navigation";
import { requireAdminAccess } from "@/lib/access";
import { requireProfile } from "@/lib/auth";

export default async function LegacyConfiguracoesEditarUsuarioPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireProfile();
  await requireAdminAccess();
  const { id } = await params;
  redirect(`/admin/usuarios/${id}`);
}

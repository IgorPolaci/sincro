import { redirect } from "next/navigation";
import { requireAdminAccess } from "@/lib/access";
import { requireProfile } from "@/lib/auth";

export default async function LegacyConfiguracoesNovoUsuarioPage() {
  await requireProfile();
  await requireAdminAccess();
  redirect("/admin/usuarios/novo");
}

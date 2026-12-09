import { redirect } from "next/navigation";
import { requireAdminAccess } from "@/lib/access";

export default async function AdminIndexPage() {
  await requireAdminAccess();
  redirect("/admin/usuarios");
}

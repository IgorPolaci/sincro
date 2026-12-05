import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { UserForm } from "@/features/users/user-form";
import { getOrganizationUserById } from "@/features/users/queries";
import { requireAdminAccess } from "@/lib/access";
import { requireProfile } from "@/lib/auth";

export const metadata = { title: "Editar usuário" };

export default async function EditUserPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminAccess();
  const [{ id }, actor] = await Promise.all([params, requireProfile()]);
  const { user, units } = await getOrganizationUserById(id);

  if (!user) {
    notFound();
  }

  return (
    <>
      <PageHeader
        title={`Editar · ${user.name}`}
        description="Ajuste dados cadastrais, perfil, ambientes permitidos e exceções de permissão."
      />
      <UserForm
        mode="edit"
        units={units}
        user={user}
        isSelf={user.id === actor.id}
      />
    </>
  );
}

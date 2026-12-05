import { PageHeader } from "@/components/shared/page-header";
import { UserForm } from "@/features/users/user-form";
import { listActiveBusinessUnits } from "@/features/users/queries";
import { requireAdminAccess } from "@/lib/access";

export const metadata = { title: "Novo usuário" };

export default async function NewUserPage() {
  await requireAdminAccess();
  const units = await listActiveBusinessUnits();

  return (
    <>
      <PageHeader
        title="Novo usuário"
        description="Defina identificação, senha inicial, perfil, ambientes e permissões por funcionalidade."
      />
      <UserForm mode="create" units={units} />
    </>
  );
}

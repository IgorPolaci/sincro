import { PageHeader } from "@/components/shared/page-header";
import { UserForm } from "@/features/users/user-form";
import { listActiveBusinessUnits } from "@/features/users/queries";
import { requireAdminAccess } from "@/lib/access";

export const metadata = { title: "Novo usuário" };

export default async function AdminNewUserPage() {
  await requireAdminAccess();
  const units = await listActiveBusinessUnits();

  return (
    <>
      <PageHeader
        title="Novo usuário"
        description="Defina os dados da conta e libere os acessos e módulos aplicáveis por loja."
        backHref="/admin/usuarios"
        preferBackHref
      />
      <UserForm mode="create" units={units} />
    </>
  );
}

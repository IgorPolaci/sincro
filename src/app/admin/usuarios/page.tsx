import Link from "next/link";
import { UserPlus } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { UsersTable } from "@/features/users/users-table";
import { listOrganizationUsers } from "@/features/users/queries";
import { requireAdminAccess } from "@/lib/access";
import { requireProfile } from "@/lib/auth";

export const metadata = { title: "Usuários e permissões" };

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  await requireAdminAccess();
  const [profile, { users, units }, resolvedSearchParams] = await Promise.all([
    requireProfile(),
    listOrganizationUsers(),
    searchParams,
  ]);

  const initialBanner =
    resolvedSearchParams.status === "criado" ? "Usuário cadastrado com sucesso." : undefined;

  return (
    <>
      <PageHeader
        title="Usuários e permissões"
        description="Gerencie colaboradores da organização e configure perfis e módulos permitidos em cada loja."
        backHref="/selecionar-negocio"
        preferBackHref
        action={
          <Link
            href="/admin/usuarios/novo"
            className="bg-primary hover:bg-primary-dark inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-white transition"
          >
            <UserPlus className="h-4 w-4" />
            Novo usuário
          </Link>
        }
      />
      <UsersTable
        users={users}
        units={units}
        currentProfileId={profile.id}
        initialBanner={initialBanner}
      />
    </>
  );
}

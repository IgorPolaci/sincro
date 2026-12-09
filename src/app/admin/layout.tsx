import Link from "next/link";
import { ArrowLeft, LogOut, Users } from "lucide-react";
import { redirect } from "next/navigation";
import { MhLogo } from "@/components/brand/mh-logo";
import { SetupRequired } from "@/components/shared/setup-required";
import { logout } from "@/features/auth/actions";
import { requireAdminAccess } from "@/lib/access";
import { requireProfile } from "@/lib/auth";
import { MH_BRAND, normalizeBrandName } from "@/lib/brand";
import { isSupabaseConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function CentralAdminLayout({ children }: { children: React.ReactNode }) {
  if (!isSupabaseConfigured()) return <SetupRequired />;

  const profile = await requireProfile();
  if (profile.must_change_password) redirect("/alterar-senha");
  await requireAdminAccess();

  const organization = profile.organizations as unknown as { name: string } | null;
  const orgName = normalizeBrandName(organization?.name);

  return (
    <div className="dashboard-shell theme-mh flex min-h-screen flex-col">
      <header className="app-topbar print:hidden">
        <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/selecionar-negocio" className="flex shrink-0 items-center gap-2.5 font-bold text-white">
              <MhLogo variant="mark" size={32} priority />
              <span className="hidden text-sm font-bold whitespace-nowrap sm:inline">{orgName}</span>
            </Link>
            <span className="hidden h-5 w-px bg-white/10 sm:inline-block" />
            <Link
              href="/admin/usuarios"
              className="app-toplink app-toplink-active inline-flex items-center gap-2 text-xs sm:text-sm"
            >
              <Users className="h-4 w-4" />
              Usuários e permissões
            </Link>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/selecionar-negocio"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/10 bg-[#111622] px-3 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-white/5 hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              Voltar à seleção
            </Link>
            <form action={logout}>
              <button
                type="submit"
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-[#111622] px-3 text-xs font-semibold text-red-300 transition hover:border-red-500/40 hover:bg-red-500/10"
              >
                <LogOut className="h-4 w-4" />
                Sair
              </button>
            </form>
          </div>
        </div>
        <div className="mh-divider" />
      </header>

      <main className="dashboard-main mx-auto w-full max-w-[1280px] flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {children}
      </main>

      <footer className="border-t border-white/8 py-3.5 print:hidden">
        <div className="mx-auto flex max-w-[1280px] items-center justify-center gap-3 px-4 text-xs text-slate-500 sm:px-6 lg:px-8">
          <MhLogo variant="monogram" size={24} />
          <span>
            {MH_BRAND.name} · Gestão central de acessos · © {new Date().getFullYear()}
          </span>
        </div>
      </footer>
    </div>
  );
}

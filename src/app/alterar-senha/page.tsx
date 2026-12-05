import { redirect } from "next/navigation";
import { KeyRound, LogOut } from "lucide-react";
import { Card } from "@/components/ui/card";
import { ForcePasswordForm } from "@/features/auth/force-password-form";
import { logout } from "@/features/auth/actions";
import { requireProfile } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Alterar senha" };

export default async function ChangePasswordPage() {
  const profile = await requireProfile();
  if (!profile.must_change_password) {
    redirect("/dashboard");
  }

  return (
    <main className="bg-background grid min-h-screen place-items-center p-6">
      <Card className="w-full max-w-md p-8">
        <div className="mb-4 flex items-center justify-between gap-3">
          <span className="bg-primary/10 text-primary inline-flex h-10 w-10 items-center justify-center rounded-xl">
            <KeyRound className="h-5 w-5" />
          </span>
          <form action={logout}>
            <button
              type="submit"
              className="text-muted hover:text-foreground inline-flex items-center gap-1.5 text-xs font-semibold"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sair
            </button>
          </form>
        </div>
        <h1 className="text-foreground text-2xl font-bold">Troca obrigatória de senha</h1>
        <p className="text-muted mt-2 text-sm">
          Olá, <span className="text-foreground font-semibold">{profile.name}</span>. Defina uma nova senha pessoal para
          acessar o sistema.
        </p>
        <ForcePasswordForm />
      </Card>
    </main>
  );
}

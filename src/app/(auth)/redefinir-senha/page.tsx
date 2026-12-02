import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card } from "@/components/ui/card";
import { PasswordResetForm } from "@/features/auth/password-reset-form";
export default function NewPasswordPage() {
  return (
    <main className="grid min-h-screen place-items-center p-6">
      <Card className="w-full max-w-md p-8">
        <Link href="/login" className="mb-6 inline-flex items-center gap-2 text-sm text-muted">
          <ArrowLeft className="h-4 w-4" />
          Voltar
        </Link>
        <h1 className="text-2xl font-bold">Definir nova senha</h1>
        <p className="mt-2 text-sm text-muted">Escolha uma senha forte, com pelo menos 10 caracteres.</p>
        <PasswordResetForm />
      </Card>
    </main>
  );
}

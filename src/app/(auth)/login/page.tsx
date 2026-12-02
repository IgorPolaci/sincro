import { Boxes } from "lucide-react";
import { LoginForm } from "@/features/auth/login-form";
import { BRAND_NAME } from "@/lib/brand";

export default function LoginPage() {
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.1fr_.9fr]">
      <section className="hidden bg-[#0d3f32] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="flex items-center gap-3 text-xl font-bold">
          <span className="rounded-xl bg-white/10 p-2">
            <Boxes />
          </span>
          {BRAND_NAME}
        </div>
        <div className="max-w-xl">
          <p className="text-sm font-semibold uppercase tracking-[.2em] text-emerald-300">Operação sob controle</p>
          <h1 className="mt-4 text-5xl font-bold leading-tight">Decisões melhores começam com dados confiáveis.</h1>
          <p className="mt-6 text-lg text-emerald-50/70">
            Clientes, catálogo, estoque, vendas e relatórios em um fluxo rastreável.
          </p>
        </div>
        <p className="text-sm text-emerald-50/50">Gestão comercial e operacional</p>
      </section>
      <section className="flex items-center justify-center bg-white p-6">
        <div className="w-full max-w-sm">
          <div className="mb-10 flex items-center gap-3 text-xl font-bold lg:hidden">
            <span className="rounded-xl bg-primary p-2 text-white">
              <Boxes />
            </span>
            {BRAND_NAME}
          </div>
          <p className="text-sm font-semibold text-primary">BEM-VINDO</p>
          <h2 className="mt-2 text-3xl font-bold">Acesse sua conta</h2>
          <p className="mt-2 text-sm text-muted">Use seu e-mail corporativo para continuar.</p>
          <LoginForm />
        </div>
      </section>
    </main>
  );
}

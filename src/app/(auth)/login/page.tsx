import { MhLogo } from "@/components/brand/mh-logo";
import { LoginForm } from "@/features/auth/login-form";
import { MH_BRAND } from "@/lib/brand";

export default function LoginPage() {
  return (
    <main className="theme-mh grid min-h-screen lg:grid-cols-[1.1fr_.9fr]">
      <section
        className="hidden bg-[#0B0B0D] p-12 text-white lg:flex lg:flex-col lg:justify-between"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 80% 50% at 50% 25%, rgb(211 34 42 / 0.25), transparent 70%)",
        }}
      >
        <div className="flex items-center gap-3 text-lg font-bold">
          <MhLogo variant="monogram" size={28} priority />
          <span>{MH_BRAND.name}</span>
        </div>
        <div className="mx-auto flex max-w-md flex-col items-center text-center">
          <MhLogo
            variant="full"
            size={160}
            priority
            className="drop-shadow-[0_14px_32px_rgba(211,34,42,0.4)]"
          />
          <h1 className="mt-6 text-3xl font-black tracking-tight text-white">{MH_BRAND.name}</h1>
          <p className="mt-2 text-sm font-medium text-[#C3C5C9]">{MH_BRAND.tagline}</p>
          <div className="mh-divider mt-6 max-w-xs" />
        </div>
        <p className="text-xs text-[#8E9196]">Gestão comercial e assistência técnica</p>
      </section>
      <section className="flex items-center justify-center bg-white p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 text-lg font-bold text-slate-900 lg:hidden">
            <MhLogo variant="mark" size={40} priority />
            <span>{MH_BRAND.name}</span>
          </div>
          <p className="text-primary text-sm font-semibold">BEM-VINDO</p>
          <h2 className="mt-2 text-3xl font-bold text-slate-900">Acesse sua conta</h2>
          <p className="mt-2 text-sm text-slate-500">Use seu e-mail corporativo para continuar.</p>
          <LoginForm />
        </div>
      </section>
    </main>
  );
}

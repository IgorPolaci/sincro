import { LogOut, ShoppingBag, Wrench } from "lucide-react";
import { redirect } from "next/navigation";
import { MhLogo } from "@/components/brand/mh-logo";
import { logout } from "@/features/auth/actions";
import { selectBusinessUnit } from "@/features/business-units/actions";
import { requireProfile } from "@/lib/auth";
import { BRAND_NAME, normalizeBrandName } from "@/lib/brand";
import { getBusinessUnitContext, type BusinessUnit } from "@/lib/business-units";

export const metadata = { title: "Selecionar negócio" };

export default async function SelectBusinessPage() {
  const [profile, { units }] = await Promise.all([requireProfile(), getBusinessUnitContext()]);
  if (profile.must_change_password) redirect("/alterar-senha");
  if (units.length === 1) redirect("/dashboard");

  return (
    <main
      className="theme-mh min-h-screen bg-[#0B0B0D] p-5 text-slate-100 sm:p-10"
      style={{
        backgroundImage:
          "radial-gradient(ellipse 75% 40% at 50% -5%, rgb(211 34 42 / 0.24), transparent 70%), repeating-linear-gradient(45deg, rgb(255 255 255 / 0.018) 0px, rgb(255 255 255 / 0.018) 1px, transparent 1px, transparent 8px)",
      }}
    >
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <MhLogo variant="monogram" size={28} priority />
            <div>
              <p className="font-bold text-white">{BRAND_NAME}</p>
              <p className="text-xs text-[#8E9196]">{profile.name}</p>
            </div>
          </div>
          <form action={logout}>
            <button className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-[#2A2C31] bg-[#17181B] px-4 text-sm font-semibold text-slate-200 transition hover:bg-[#2A2C31]">
              <LogOut className="h-4 w-4" />
              Sair
            </button>
          </form>
        </header>

        <section className="py-12 text-center sm:py-14">
          <p className="text-primary text-xs font-bold tracking-[0.22em] uppercase">Ambiente de trabalho</p>
          <h1 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-4xl">
            Qual negócio você deseja acessar?
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-sm text-[#8E9196]">
            Cada negócio possui sua própria operação, estoque e caixa. Clientes, usuários e alguns cadastros continuam
            compartilhados.
          </p>
        </section>

        <div className="grid gap-6 md:grid-cols-2">
          {units.map((unit) => (
            <BusinessChoice key={unit.id} unit={unit} />
          ))}
        </div>
      </div>
    </main>
  );
}

function BusinessChoice({ unit }: { unit: BusinessUnit }) {
  const assistance = unit.type === "TECHNICAL_ASSISTANCE";
  const displayName =
    assistance && unit.name === "Assistência Técnica" ? BRAND_NAME : normalizeBrandName(unit.name, unit.name);

  if (assistance) {
    return (
      <form action={selectBusinessUnit}>
        <input type="hidden" name="businessUnitId" value={unit.id} />
        <input type="hidden" name="returnTo" value="/dashboard" />
        <button className="group mh-glow mh-sheen relative flex min-h-72 w-full cursor-pointer flex-col overflow-hidden rounded-2xl border border-[#C3C5C9]/45 bg-gradient-to-br from-[#8C0F14]/55 via-[#17181B] to-[#0B0B0D] p-7 text-left shadow-2xl shadow-black/50 transition hover:-translate-y-1">
          <Wrench
            aria-hidden="true"
            className="pointer-events-none absolute -right-4 bottom-8 h-32 w-32 -rotate-12 text-[#C3C5C9] opacity-[0.07]"
          />
          <div className="pointer-events-none absolute -top-5 -right-5 opacity-95 transition duration-300 group-hover:scale-105">
            <MhLogo variant="mark" size={116} priority />
          </div>
          <span className="mh-metal inline-flex w-fit rounded-xl p-3">
            <Wrench className="h-6 w-6" />
          </span>
          <h2 className="mt-6 pr-20 text-2xl font-black text-white">{displayName}</h2>
          <p className="mt-3 flex-1 pr-10 text-sm leading-6 text-[#C3C5C9]">
            Ordens de serviço, equipamentos, técnicos, peças, laudos, garantias e atendimento no balcão.
          </p>
          <p className="mt-3 text-xs font-semibold tracking-wide text-[#8E9196]">
            Celulares · Informática · Laudos · Garantias
          </p>
          <span className="bg-primary group-hover:bg-primary-dark mt-5 inline-flex w-fit items-center rounded-lg px-4 py-2 text-sm font-semibold text-white shadow-md shadow-black/40 transition">
            Entrar na bancada →
          </span>
        </button>
      </form>
    );
  }

  return (
    <form action={selectBusinessUnit}>
      <input type="hidden" name="businessUnitId" value={unit.id} />
      <input type="hidden" name="returnTo" value="/dashboard" />
      <button className="group flex min-h-72 w-full cursor-pointer flex-col rounded-2xl border border-[#2A2C31] bg-[#17181B] p-7 text-left shadow-xl shadow-black/30 transition hover:-translate-y-1 hover:border-emerald-500/45">
        <span className="inline-flex w-fit rounded-2xl bg-emerald-500/15 p-4 text-emerald-400">
          <ShoppingBag className="h-8 w-8" />
        </span>
        <h2 className="mt-6 text-2xl font-bold text-white">{displayName}</h2>
        <p className="mt-3 flex-1 text-sm leading-6 text-[#8E9196]">
          Pedidos, catálogo online, PDV, preparo, entrega ou retirada, cupons, fidelidade e operação comercial.
        </p>
        <span className="mt-6 font-semibold text-emerald-400 group-hover:underline">Acessar este negócio →</span>
      </button>
    </form>
  );
}

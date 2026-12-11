import { ArrowRight, BriefcaseBusiness, LogOut, ShieldAlert, Users } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { BrandLogo } from "@/components/brand/brand-logo";
import { MhLogo } from "@/components/brand/mh-logo";
import { logout } from "@/features/auth/actions";
import { selectBusinessUnit } from "@/features/business-units/actions";
import { BRAND_NAME, type BrandIdentity } from "@/lib/brand";
import type { BusinessUnit } from "@/lib/business-units";
import styles from "./business-selector.module.css";

type Choice = {
  unit: BusinessUnit;
  brand: BrandIdentity;
  status: string | null;
};

type BusinessSelectorProps = {
  name: string;
  avatarUrl: string | null;
  choices: Choice[];
  canManageOrgUsers: boolean;
  accessDenied: boolean;
  unitRevoked: boolean;
};

export function BusinessSelector({
  name, avatarUrl, choices, canManageOrgUsers, accessDenied, unitRevoked,
}: BusinessSelectorProps) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";

  return (
    <main className={styles.screen}>
      <SelectorBackdrop />
      <div className={styles.shell}>
        <header className={styles.bar}>
          <div className={styles.identity}>
            <span aria-hidden="true" className={styles.avatar}>
              {avatarUrl ? <Image src={avatarUrl} alt="" width={40} height={40} unoptimized /> : initials}
            </span>
            <span className={styles.name}>{name}</span>
            <span aria-hidden="true" className={styles.separator} />
            <span className={styles.workspace}><BriefcaseBusiness aria-hidden="true" /> Ambiente de Trabalho</span>
          </div>
          <nav aria-label="Conta" className={styles.account}>
            {canManageOrgUsers && (
              <Link href="/admin/usuarios" className={styles.accountButton}>
                <Users aria-hidden="true" /> Usuários e permissões
              </Link>
            )}
            <form action={logout}>
              <button type="submit" className={styles.accountButton}><LogOut aria-hidden="true" /> Sair</button>
            </form>
          </nav>
        </header>

        <section className={styles.intro} aria-labelledby="selector-title">
          <h1 id="selector-title">Qual negócio você deseja acessar?</h1>
          <p>Escolha o negócio que deseja acessar. Cada loja tem seus próprios dados e permissões.</p>
        </section>

        {unitRevoked && (
          <p role="alert" className={styles.notice}>
            <ShieldAlert aria-hidden="true" /> Seu acesso à loja anterior foi revogado ou alterado. Selecione uma loja autorizada abaixo.
          </p>
        )}
        {accessDenied && (
          <p role="alert" className={styles.notice}>
            <ShieldAlert aria-hidden="true" /> Acesso negado. Você não tem permissão para acessar o recurso solicitado.
          </p>
        )}

        {choices.length > 0 ? (
          <div className={styles.choices}>
            {choices.map((choice) => <BusinessChoice key={choice.unit.id} {...choice} />)}
          </div>
        ) : (
          <section className={styles.empty}>
            <ShieldAlert aria-hidden="true" className="mx-auto size-8 text-amber-300" />
            <h2 className="mt-4 text-xl font-bold">Sem acesso a lojas</h2>
            <p className="mt-2 text-sm leading-6 text-slate-300">
              {canManageOrgUsers
                ? "Sua conta administrativa não está vinculada a nenhuma loja no momento. Acesse Usuários e permissões para liberar os acessos."
                : "Sua conta não possui lojas liberadas no momento. Solicite ao administrador da organização a liberação de acesso."}
            </p>
            {canManageOrgUsers && (
              <Link href="/admin/usuarios" className={`${styles.accountButton} mt-5`}>
                <Users aria-hidden="true" /> Abrir Usuários e permissões
              </Link>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

function BusinessChoice({ unit, brand, status }: Choice) {
  const assistance = unit.type === "TECHNICAL_ASSISTANCE";
  const chips = assistance ? ["Celulares", "Informática", "Laudos", "Garantias"] : ["Catálogo Online", "PDV", "Entregas", "Fidelidade"];

  return (
    <form action={selectBusinessUnit} className={`${styles.card} ${assistance ? styles.assistance : styles.delivery}`}>
      <input type="hidden" name="businessUnitId" value={unit.id} />
      <input type="hidden" name="returnTo" value="/dashboard" />
      <div className={styles.logo}>
        {assistance
          ? <MhLogo variant="full" size={234} priority />
          : <BrandLogo brand={brand} size={220} />}
      </div>
      <h2>{assistance ? BRAND_NAME : brand.name}</h2>
      <p className={styles.description}>
        {assistance
          ? "Ordens de serviço, equipamentos, técnicos, peças, laudos, garantias e atendimento no balcão."
          : "Pedidos, catálogo online, PDV, preparo, entrega ou retirada, cupons, fidelidade e operação comercial."}
      </p>
      <ul aria-label="Funcionalidades" className={styles.chips}>
        {chips.map((chip) => <li key={chip} className={styles.pill}>{chip}</li>)}
      </ul>
      <div className={styles.cardActions}>
        <button type="submit" className={styles.enter}>
          {assistance ? "Entrar na bancada" : "Acessar este negócio"}
          <ArrowRight aria-hidden="true" />
        </button>
        <div className={styles.status}>
          {status && <p className={styles.pill}>{status}</p>}
        </div>
      </div>
    </form>
  );
}

function SelectorBackdrop() {
  return (
    <div aria-hidden="true" className={styles.backdrop}>
      <svg viewBox="0 0 1024 1152" preserveAspectRatio="none" className={styles.circuits} focusable="false">
        <defs>
          <pattern id="selector-grid" width="64" height="64" patternUnits="userSpaceOnUse">
            <path d="M64 0H0V64" fill="none" stroke="currentColor" strokeOpacity=".27" />
          </pattern>
          <radialGradient id="selector-grid-fade" cx=".26" cy=".78" r=".78">
            <stop stopColor="white" />
            <stop offset="1" stopColor="black" />
          </radialGradient>
          <mask id="selector-circuit-mask">
            <rect width="1024" height="1152" fill="url(#selector-grid-fade)" />
          </mask>
        </defs>
        <g mask="url(#selector-circuit-mask)" fill="none" stroke="currentColor" strokeWidth="2">
          <rect width="1024" height="1152" stroke="none" fill="url(#selector-grid)" />
          <path d="M0 316h820l55-55h149M0 705h185l35-35m-220 53h185M0 870h151l79-79h245l60-60h480M0 886h157l76-76h245l65-65h481M0 901h171l78-77h226m-44 328V999l62-62V635l54-54h477M156 1152V568l54-54h592l25-25h197M177 1152V966l63-64v-40M191 1152V975l80-78V814M110 754h265l56-56h270M510 135v204l61 63h275l54 56h21m-395-308v179l58 58h240l41-45h159m-299 669V556l48-48h251m-632 644V981l58-58V805" />
          <circle cx="107" cy="754" r="6" />
          <circle cx="920" cy="464" r="6" />
          <circle cx="240" cy="862" r="5" fill="currentColor" />
          <circle cx="701" cy="698" r="6" />
        </g>
      </svg>
      <svg viewBox="0 0 1024 1152" preserveAspectRatio="none" className={styles.mist} focusable="false">
        <defs>
          <filter id="selector-mist-flow" x="-.3" y="-.3" width="1.6" height="1.6">
            <feTurbulence type="fractalNoise" baseFrequency=".009 .017" numOctaves="3" seed="12" />
            <feDisplacementMap in="SourceGraphic" scale="78" xChannelSelector="R" yChannelSelector="G" />
            <feGaussianBlur stdDeviation="1.6" />
          </filter>
          <linearGradient id="selector-mist-color" x1="0" y1="1" x2="1" y2="0">
            <stop stopColor="#2b6fd2" stopOpacity=".02" />
            <stop offset=".32" stopColor="#579dff" stopOpacity=".54" />
            <stop offset=".62" stopColor="#9cbdde" stopOpacity=".46" />
            <stop offset="1" stopColor="#6d9cff" stopOpacity=".02" />
          </linearGradient>
          <filter id="selector-mist-wisps" x="-.3" y="-.3" width="1.6" height="1.6">
            <feTurbulence type="fractalNoise" baseFrequency=".021 .03" numOctaves="3" seed="5" />
            <feDisplacementMap in="SourceGraphic" scale="31" xChannelSelector="R" yChannelSelector="G" />
            <feGaussianBlur stdDeviation=".55" />
          </filter>
        </defs>
        <g fill="none" stroke="url(#selector-mist-color)" filter="url(#selector-mist-flow)">
          <path strokeWidth="18" opacity=".28" d="M295 1130C402 1042 79 1050 130 919S252 847 168 825 58 752 140 715 271 767 302 675 167 518 269 471 406 498 480 398 591 334 569 275 467 238 533 198M488 1049C214 943 489 881 354 766S336 660 513 624 757 680 704 562 648 476 740 421 834 384 796 302" />
          <path strokeWidth="5" opacity=".52" d="M289 1129C379 1027 84 1052 138 920S245 855 168 824 59 755 145 719 278 768 306 673 179 515 270 476 415 495 482 401 597 331 574 275 466 243 537 201M503 1055C218 942 511 891 366 772S339 663 516 628 755 677 708 563 657 479 745 428 839 386 801 298M870 753C817 697 930 598 877 550s-64 44-134-37 85-111 93-153" />
          <path strokeWidth="2" opacity=".8" d="M287 1135C391 1041 89 1052 150 924S247 847 176 821 65 751 155 714 279 764 309 672 176 523 277 472 416 498 489 403 603 336 579 276 473 247 540 196M509 1062C226 945 509 887 368 773S337 658 522 625 769 677 714 564 658 481 752 427 838 382 800 287M878 751C823 694 932 599 882 551s-59 45-133-39 84-101 93-148" />
        </g>
        <g fill="none" stroke="url(#selector-mist-color)" filter="url(#selector-mist-wisps)">
          <path strokeWidth="8" opacity=".30" d="M542 216c66 14-33 66 28 76 42 8 59-44 65-9 11 54-105 43-93 111M158 898c33-74-94-71-84-140 9-57 87-25 75-82M811 345c-32 51 57 48 34 108-19 51-93 27-72 81M141 913c-83 61 40 119 91 98 72-29 106 16 64 74" />
          <path strokeWidth="2.5" opacity=".8" d="M537 217c56 7-31 64 30 75 42 7 62-44 69-7 9 48-105 48-91 109m-10-176c56 12-34 66 27 79 31 7 58-38 64-10 11 50-99 31-93 98m21-153c40 1-40 72 18 72 40 0 54-45 66-12 9 37-89 40-80 91M158 899c30-68-80-52-91-124-8-52 75-35 82-89m29 224c16-60-112-73-101-133 8-42 75-37 75-77m-7 200c42-75-96-65-93-126 4-64 104-27 88-86M806 345c-35 52 52 46 32 103-15 42-75 38-65 95m36-199c-25 48 57 49 39 103-19 54-94 20-80 85M140 913c-80 62 44 117 93 96 75-32 101 17 62 74m-145-165c-89 56 36 122 82 102 67-30 130 19 66 74" />
        </g>
      </svg>
    </div>
  );
}

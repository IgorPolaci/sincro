import Link from "next/link";
import { notFound } from "next/navigation";
import { MapPin, Pencil } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext, type BusinessUnit } from "@/lib/business-units";
import { hasAccess, requireAccess } from "@/lib/access";
import { formatCep, formatDocument } from "@/lib/br-documents";
import { formatCurrency, formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

const tabs = [
  { id: "dados", label: "Dados gerais" },
  { id: "endereco", label: "Endereço" },
  { id: "compras", label: "Compras" },
  { id: "orcamentos", label: "Orçamentos" },
  { id: "historico", label: "Histórico" },
] as const;

type TabId = (typeof tabs)[number]["id"];
type Customer = {
  id: string;
  name: string;
  type: "PERSON" | "COMPANY";
  document: string | null;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  legal_name: string | null;
  state_registration: string | null;
  birth_date: string | null;
  notes: string | null;
  active: boolean;
  business_unit_id?: string;
  created_at: string;
  updated_at: string;
};
type Address = {
  id: string;
  type: string;
  zip_code: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  country: string;
  is_primary: boolean;
};
type Purchase = {
  id: string;
  source: "SALE" | "ORDER" | "SERVICE_ORDER";
  number: string;
  status: string;
  total: number | string;
  created_at: string;
};
type Quote = {
  id: string;
  number: string;
  status: string;
  total: number | string;
  valid_until: string | null;
  created_at: string;
};
type TimelineEvent = { id: string; title: string; description: string; date: string; href?: string };

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ aba?: string; [key: string]: string | string[] | undefined }>;
};

export default async function CustomerDetail({ params, searchParams }: PageProps) {
  await requireAccess("customer.view");
  const [{ id }, query, { current }, canUpdate] = await Promise.all([
    params,
    searchParams,
    getBusinessUnitContext(),
    hasAccess("customer.update"),
  ]);
  if (query.aba === "financeiro") notFound();
  if (!current) notFound();
  const activeTab = isTab(query.aba) ? query.aba : "dados";
  const supabase = await createClient();
  const { data } = await supabase
    .from("customers")
    .select("*")
    .eq("id", id)
    .eq("business_unit_id", current.id)
    .maybeSingle();
  if (!data) notFound();
  const customer = data as Customer;
  const formattedDocument = formatDocument(customer.document, customer.type);

  return (
    <>
      <PageHeader
        title={customer.name}
        description={formattedDocument || "Cliente sem documento cadastrado"}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {canUpdate && (
              <Link
                href={`/clientes/${customer.id}/editar`}
                className="border-border bg-card hover:bg-surface-elevated inline-flex h-9 items-center gap-2 rounded-lg border px-3.5 text-sm font-semibold transition"
              >
                <Pencil className="h-4 w-4" />
                Editar
              </Link>
            )}
            <Badge tone={customer.active ? "success" : "neutral"}>{customer.active ? "Ativo" : "Inativo"}</Badge>
          </div>
        }
      />
      <nav aria-label="Seções do cliente" className="flex gap-2 overflow-x-auto border-b">
        {tabs.map((tab) => (
          <Link
            key={tab.id}
            href={tab.id === "dados" ? `/clientes/${id}` : `/clientes/${id}?aba=${tab.id}`}
            aria-current={activeTab === tab.id ? "page" : undefined}
            className={`border-b-2 px-3 py-3 text-sm font-medium whitespace-nowrap transition ${
              activeTab === tab.id
                ? "border-primary text-primary"
                : "text-muted border-transparent hover:border-slate-300 hover:text-slate-700"
            }`}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      <CustomerTabContent tab={activeTab} customer={customer} unit={current} canUpdate={canUpdate} />
    </>
  );
}

async function CustomerTabContent({
  tab,
  customer,
  unit,
  canUpdate,
}: {
  tab: TabId;
  customer: Customer;
  unit: BusinessUnit;
  canUpdate: boolean;
}) {
  if (tab === "dados") return <GeneralData customer={customer} />;
  if (tab === "endereco") return <Addresses customerId={customer.id} canUpdate={canUpdate} />;
  if (tab === "compras") return <Purchases customerId={customer.id} unit={unit} />;
  if (tab === "orcamentos") return <Quotes customerId={customer.id} unit={unit} />;
  return <History customer={customer} />;
}

async function GeneralData({ customer }: { customer: Customer }) {
  const supabase = await createClient();
  const { data: addressRows } = await supabase
    .from("customer_addresses")
    .select("id,type,zip_code,street,number,complement,neighborhood,city,state,country,is_primary")
    .eq("customer_id", customer.id)
    .order("is_primary", { ascending: false })
    .order("created_at")
    .limit(1);

  const primaryAddress = ((addressRows as Address[] | null)?.[0] ?? null) as Address | null;
  const addressSummary = primaryAddress
    ? [
        formatStreet(primaryAddress),
        formatCity(primaryAddress),
        primaryAddress.zip_code ? `CEP ${formatCep(primaryAddress.zip_code)}` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  const fields = [
    ["Tipo", customer.type === "PERSON" ? "Pessoa física" : "Pessoa jurídica"],
    ["Documento", formatDocument(customer.document, customer.type)],
    ["E-mail", customer.email],
    ["Telefone", customer.phone],
    ["WhatsApp", customer.whatsapp],
    ["Endereço", addressSummary],
    ["Razão social", customer.legal_name],
    ["Inscrição estadual", customer.state_registration],
    ["Nascimento", formatDate(customer.birth_date)],
    ["Cliente desde", formatDate(customer.created_at)],
    ["Observações", customer.notes],
  ];
  return (
    <Card className="grid gap-6 p-6 sm:grid-cols-2 lg:grid-cols-3">
      {fields.map(([label, value]) => (
        <div key={label}>
          <p className="text-muted text-xs font-semibold tracking-wide uppercase">{label}</p>
          <p className="mt-1 text-sm whitespace-pre-wrap">{value || "—"}</p>
        </div>
      ))}
    </Card>
  );
}

async function Addresses({ customerId, canUpdate }: { customerId: string; canUpdate: boolean }) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("customer_addresses")
    .select("id,type,zip_code,street,number,complement,neighborhood,city,state,country,is_primary")
    .eq("customer_id", customerId)
    .order("is_primary", { ascending: false })
    .order("created_at");
  const addresses = (data ?? []) as Address[];
  if (!addresses.length)
    return (
      <Card className="space-y-4 p-6">
        <EmptyState title="Nenhum endereço cadastrado" description="Este cliente ainda não possui um endereço salvo." />
        {canUpdate && (
          <div className="flex justify-center">
            <Link
              href={`/clientes/${customerId}/editar#endereco`}
              className="bg-primary hover:bg-primary-dark inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-white transition"
            >
              <Pencil className="h-4 w-4" />
              Cadastrar endereço
            </Link>
          </div>
        )}
      </Card>
    );
  return (
    <div className="space-y-4">
      {canUpdate && (
        <div className="flex justify-end">
          <Link
            href={`/clientes/${customerId}/editar#endereco`}
            className="border-border bg-card hover:bg-surface-elevated inline-flex h-9 items-center gap-2 rounded-lg border px-3.5 text-sm font-semibold transition"
          >
            <Pencil className="h-4 w-4" />
            Editar endereço
          </Link>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {addresses.map((address) => (
          <Card key={address.id} className="p-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-2">
                <MapPin className="text-primary h-4 w-4" />
                <h2 className="font-semibold">{address.type === "MAIN" ? "Endereço principal" : address.type}</h2>
              </div>
              {address.is_primary && <Badge tone="success">Principal</Badge>}
            </div>
            <p className="mt-4 text-sm">{formatStreet(address)}</p>
            <p className="text-muted mt-1 text-sm">{formatCity(address)}</p>
            <p className="text-muted mt-1 text-sm">CEP {formatCep(address.zip_code) || "não informado"}</p>
          </Card>
        ))}
      </div>
    </div>
  );
}

async function Purchases({ customerId, unit }: { customerId: string; unit: BusinessUnit }) {
  const supabase = await createClient();

  const salesPromise =
    unit.type === "STORE_DELIVERY"
      ? supabase
          .from("sales")
          .select("id,number,status,total,created_at")
          .eq("customer_id", customerId)
          .eq("business_unit_id", unit.id)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] });

  const ordersPromise =
    unit.type === "STORE_DELIVERY"
      ? supabase
          .from("online_orders")
          .select("id,number,status,total,created_at")
          .eq("customer_id", customerId)
          .eq("business_unit_id", unit.id)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] });

  const serviceOrdersPromise =
    unit.type === "TECHNICAL_ASSISTANCE"
      ? supabase
          .from("service_orders")
          .select("id,number,total,created_at,service_order_statuses(name)")
          .eq("customer_id", customerId)
          .eq("business_unit_id", unit.id)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] });

  const [salesResult, ordersResult, serviceOrdersResult] = await Promise.all([
    salesPromise,
    ordersPromise,
    serviceOrdersPromise,
  ]);
  const purchases: Purchase[] = [
    ...(salesResult.data ?? []).map((row) => ({ ...row, source: "SALE" as const })),
    ...(ordersResult.data ?? []).map((row) => ({ ...row, source: "ORDER" as const })),
    ...(serviceOrdersResult.data ?? []).map((row) => ({
      id: row.id,
      number: row.number,
      total: row.total,
      created_at: row.created_at,
      status: (row.service_order_statuses as unknown as { name: string } | null)?.name ?? "Em andamento",
      source: "SERVICE_ORDER" as const,
    })),
  ].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  if (!purchases.length)
    return (
      <Card>
        <EmptyState
          title="Nenhuma operação encontrada nesta unidade"
          description="Operações deste cliente no ambiente ativo aparecerão aqui."
        />
      </Card>
    );
  const total = purchases
    .filter((item) => !["CANCELLED", "CANCELADO"].includes(item.status))
    .reduce((sum, item) => sum + Number(item.total), 0);
  return (
    <div className="space-y-4">
      <Card className="grid gap-4 p-5 sm:grid-cols-2">
        <Metric label="Operações encontradas" value={String(purchases.length)} />
        <Metric label="Valor movimentado" value={formatCurrency(total)} />
      </Card>
      <Card className="divide-y">
        {purchases.map((purchase) => {
          const href =
            purchase.source === "SALE"
              ? `/vendas/${purchase.id}`
              : purchase.source === "SERVICE_ORDER"
                ? `/ordens-de-servico/${purchase.id}`
                : "/pedidos";
          return (
            <Link
              key={`${purchase.source}-${purchase.id}`}
              href={href}
              className="grid gap-3 px-5 py-4 text-sm hover:bg-slate-50 sm:grid-cols-[1fr_160px_130px] sm:items-center"
            >
              <div>
                <p className="font-semibold">
                  {purchaseLabel(purchase.source)} {purchase.number}
                </p>
                <p className="text-muted mt-1 text-xs">{formatDateTime(purchase.created_at)}</p>
              </div>
              <StatusBadge status={purchase.status} />
              <strong className="sm:text-right">{formatCurrency(purchase.total)}</strong>
            </Link>
          );
        })}
      </Card>
    </div>
  );
}

async function Quotes({ customerId, unit }: { customerId: string; unit: BusinessUnit }) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("quotes")
    .select("id,number,status,total,valid_until,created_at")
    .eq("customer_id", customerId)
    .eq("business_unit_id", unit.id)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  const quotes = (data ?? []) as Quote[];
  if (!quotes.length)
    return (
      <Card>
        <EmptyState
          title="Nenhum orçamento encontrado"
          description="Os orçamentos emitidos para este cliente aparecerão aqui."
        />
      </Card>
    );
  return (
    <Card className="divide-y">
      {quotes.map((quote) => (
        <Link
          key={quote.id}
          href={`/orcamentos/${quote.id}`}
          className="grid gap-3 px-5 py-4 text-sm hover:bg-slate-50 sm:grid-cols-[1fr_160px_130px] sm:items-center"
        >
          <div>
            <p className="font-semibold">Orçamento {quote.number}</p>
            <p className="text-muted mt-1 text-xs">
              Criado em {formatDate(quote.created_at)} · validade {formatDate(quote.valid_until)}
            </p>
          </div>
          <StatusBadge status={quote.status} />
          <strong className="sm:text-right">{formatCurrency(quote.total)}</strong>
        </Link>
      ))}
    </Card>
  );
}

async function History({ customer }: { customer: Customer }) {
  const supabase = await createClient();
  const [auditResult, salesResult, ordersResult, quotesResult, serviceOrdersResult] = await Promise.all([
    supabase
      .from("audit_logs")
      .select("id,action,created_at")
      .eq("entity", "customers")
      .eq("entity_id", customer.id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("sales")
      .select("id,number,status,created_at")
      .eq("customer_id", customer.id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("online_orders")
      .select("id,number,status,created_at")
      .eq("customer_id", customer.id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("quotes")
      .select("id,number,status,created_at")
      .eq("customer_id", customer.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("service_orders")
      .select("id,number,created_at")
      .eq("customer_id", customer.id)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);
  const events: TimelineEvent[] = [
    {
      id: `customer-${customer.id}`,
      title: "Cliente cadastrado",
      description: "Cadastro criado no sistema",
      date: customer.created_at,
    },
    ...(auditResult.data ?? []).map((row) => ({
      id: `audit-${row.id}`,
      title: auditTitle(row.action),
      description: "Dados cadastrais do cliente",
      date: row.created_at,
    })),
    ...(salesResult.data ?? []).map((row) => ({
      id: `sale-${row.id}`,
      title: `Venda ${row.number}`,
      description: statusLabel(row.status),
      date: row.created_at,
      href: `/vendas/${row.id}`,
    })),
    ...(ordersResult.data ?? []).map((row) => ({
      id: `order-${row.id}`,
      title: `Pedido online ${row.number}`,
      description: statusLabel(row.status),
      date: row.created_at,
      href: "/pedidos",
    })),
    ...(quotesResult.data ?? []).map((row) => ({
      id: `quote-${row.id}`,
      title: `Orçamento ${row.number}`,
      description: statusLabel(row.status),
      date: row.created_at,
      href: `/orcamentos/${row.id}`,
    })),
    ...(serviceOrdersResult.data ?? []).map((row) => ({
      id: `service-${row.id}`,
      title: `Ordem de serviço ${row.number}`,
      description: "Atendimento técnico",
      date: row.created_at,
      href: `/ordens-de-servico/${row.id}`,
    })),
  ]
    .filter((event, index, all) => all.findIndex((candidate) => candidate.id === event.id) === index)
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, 100);
  return (
    <Card className="p-5">
      <div className="space-y-0">
        {events.map((event, index) => {
          const content = (
            <div className="pb-6 pl-8">
              <p className="font-semibold">{event.title}</p>
              <p className="text-muted mt-1 text-sm">{event.description}</p>
              <p className="text-muted mt-1 text-xs">{formatDateTime(event.date)}</p>
            </div>
          );
          return (
            <div key={event.id} className="relative">
              {index < events.length - 1 && <div className="absolute top-4 left-[7px] h-full w-px bg-slate-200" />}
              <div className="bg-primary absolute top-1.5 left-0 h-4 w-4 rounded-full border-4 border-white shadow-sm" />
              {event.href ? (
                <Link href={event.href} className="block rounded-lg hover:bg-slate-50">
                  {content}
                </Link>
              ) : (
                content
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-muted text-xs font-semibold tracking-wide uppercase">{label}</p>
      <p className="mt-1 text-xl font-bold">{value}</p>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const tone = statusTone(status);
  return <Badge tone={tone}>{statusLabel(status)}</Badge>;
}

function isTab(value: string | string[] | undefined): value is TabId {
  return typeof value === "string" && tabs.some((tab) => tab.id === value);
}

function formatStreet(address: Address) {
  const street = [address.street, address.number].filter(Boolean).join(", ");
  return [street, address.complement].filter(Boolean).join(" · ") || "Logradouro não informado";
}

function formatCity(address: Address) {
  const city = [address.city, address.state].filter(Boolean).join(" / ");
  return (
    [address.neighborhood, city, address.country !== "BR" ? address.country : null].filter(Boolean).join(" · ") ||
    "Localidade não informada"
  );
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

function purchaseLabel(source: Purchase["source"]) {
  if (source === "SALE") return "Venda";
  if (source === "ORDER") return "Pedido online";
  return "Ordem de serviço";
}

function auditTitle(action: string) {
  const labels: Record<string, string> = {
    CREATE: "Cliente cadastrado",
    UPDATE: "Cadastro atualizado",
    DELETE: "Cliente movido para a lixeira",
    RESTORE: "Cliente restaurado",
  };
  return labels[action] ?? `Cadastro: ${action}`;
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    OPEN: "Aberta",
    COMPLETED: "Concluída",
    CANCELLED: "Cancelada",
    REFUNDED: "Estornada",
    NEW: "Novo",
    CONFIRMED: "Confirmado",
    PREPARING: "Em preparação",
    READY: "Pronto",
    OUT_FOR_DELIVERY: "Saiu para entrega",
    DELIVERED: "Entregue",
    DRAFT: "Rascunho",
    SENT: "Enviado",
    APPROVED: "Aprovado",
    REJECTED: "Rejeitado",
    EXPIRED: "Expirado",
    CONVERTED: "Convertido",
    PENDING: "Pendente",
    PAID: "Pago",
    PARTIAL: "Parcial",
    OVERDUE: "Vencido",
  };
  return labels[status] ?? status;
}

function statusTone(status: string): "neutral" | "success" | "warning" | "danger" {
  if (["COMPLETED", "DELIVERED", "PAID", "APPROVED", "CONVERTED"].includes(status)) return "success";
  if (["CANCELLED", "REFUNDED", "REJECTED", "EXPIRED", "OVERDUE"].includes(status)) return "danger";
  if (
    ["OPEN", "NEW", "CONFIRMED", "PREPARING", "READY", "OUT_FOR_DELIVERY", "SENT", "PENDING", "PARTIAL"].includes(
      status,
    )
  )
    return "warning";
  return "neutral";
}

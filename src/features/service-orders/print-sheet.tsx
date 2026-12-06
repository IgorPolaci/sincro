import { Scissors } from "lucide-react";
import { MhLogo } from "@/components/brand/mh-logo";
import { MH_BRAND } from "@/lib/brand";
import { formatCurrency, formatDate } from "@/lib/utils";

export type PrintDocumentType = "ENTRY" | "QUOTE" | "RECEIPT" | "WARRANTY" | "TECHNICAL_REPORT";
export type PrintPaperFormat = "A4" | "THERMAL_80" | "THERMAL_58";

export type PrintOrganization = {
  name: string;
  legal_name?: string | null;
  document?: string | null;
  email?: string | null;
  phone?: string | null;
  logo_url?: string | null;
};

export type PrintUnitInfo = {
  name?: string | null;
  tagline?: string | null;
  address?: string | null;
  stateRegistration?: string | null;
};

export type PrintCustomer = {
  name: string;
  document: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
};

export type PrintCustomerAddress = {
  zip_code: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
} | null;

export type PrintOrderItem = {
  id: string;
  description?: string;
  product_name?: string;
  quantity: number | string;
  unit_price: number | string;
  total: number | string;
};

export type PrintOrderData = {
  id: string;
  number: string;
  created_at: string;
  equipment_name: string;
  brand_name: string | null;
  model_name: string | null;
  serial_number: string | null;
  imei: string | null;
  color: string | null;
  voltage: string | null;
  invoice_number: string | null;
  accessories: string | null;
  reported_defect: string;
  visible_damage: string | null;
  general_notes: string | null;
  service_total: number | string;
  parts_total: number | string;
  discount: number | string;
  total: number | string;
  advance_amount: number | string;
  warranty_until: string | null;
  statusName: string;
  attendantName: string | null;
  technicianName: string | null;
};

const documentLabels: Record<PrintDocumentType, string> = {
  ENTRY: "Entrada de Ordem de Serviço",
  QUOTE: "Orçamento de Serviço",
  RECEIPT: "Recibo de Serviço",
  WARRANTY: "Termo de Garantia",
  TECHNICAL_REPORT: "Laudo Técnico",
};

const paperClasses: Record<PrintPaperFormat, string> = {
  A4: "print-sheet--a4",
  THERMAL_80: "print-sheet--80",
  THERMAL_58: "print-sheet--58",
};

const DEFAULT_WARRANTY_TEXT =
  "Garantia de 90 dias sobre o serviço executado, desde a data de entrega do aparelho. A garantia não cobre danos, violação nos selos, contato com líquidos ou tela com riscos e trincos (USE SEMPRE COM PELÍCULA).";

function formatEntryDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}

export function ServiceOrderPrintSheet({
  organization,
  unitInfo,
  customer,
  address,
  order,
  services,
  parts,
  documentType,
  paperFormat,
  printedAt,
}: {
  organization: PrintOrganization;
  unitInfo?: PrintUnitInfo;
  customer: PrintCustomer;
  address: PrintCustomerAddress;
  order: PrintOrderData;
  services: PrintOrderItem[];
  parts: PrintOrderItem[];
  documentType: PrintDocumentType;
  paperFormat: PrintPaperFormat;
  printedAt: string;
}) {
  const isThermal = paperFormat !== "A4";
  const displayOrderNumber = order.number;
  const contactPhone = customer.whatsapp || customer.phone || "—";
  const serialAndImei = [order.serial_number, order.imei].filter(Boolean).join(" / ") || "—";
  const voltageAndColor = [order.voltage, order.color].filter(Boolean).join(" · ") || "—";
  const attendantDisplay =
    order.attendantName && order.technicianName && order.attendantName !== order.technicianName
      ? `${order.attendantName} (Téc.: ${order.technicianName})`
      : order.attendantName || order.technicianName || "—";
  const totalValue = Number(order.total) || 0;
  const discountValue = Number(order.discount) || 0;
  const advanceValue = Number(order.advance_amount) || 0;
  const amountDue = Math.max(0, totalValue - advanceValue);
  const showItemsSection =
    (services.length > 0 || parts.length > 0) &&
    (documentType === "QUOTE" || documentType === "RECEIPT" || documentType === "WARRANTY");

  if (isThermal) {
    return (
      <article className={`print-sheet relative overflow-hidden ${paperClasses[paperFormat]}`}>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 hidden items-center justify-center print:flex"
        >
          <MhLogo variant="mark" size={160} className="opacity-[0.04]" />
        </div>
        <header className="relative border-b border-slate-900 pb-2 text-center">
          {!organization.logo_url && (
            <div className="mb-1 flex justify-center">
              <MhLogo variant="mono" size={44} />
            </div>
          )}
          <p className="text-sm font-extrabold uppercase tracking-tight text-slate-900">{organization.name}</p>
          <p className="text-[9.5px] font-medium text-slate-600">{unitInfo?.tagline || MH_BRAND.tagline}</p>
          {organization.document && <p className="text-[10px] text-slate-600">CNPJ: {organization.document}</p>}
          {(organization.phone || organization.email) && (
            <p className="text-[10px] text-slate-600">
              {[organization.phone, organization.email].filter(Boolean).join(" · ")}
            </p>
          )}
          {unitInfo?.address && <p className="text-[10px] text-slate-600">{unitInfo.address}</p>}
          <div className="mt-2 rounded bg-slate-900 px-2 py-1 text-white">
            <p className="text-[9px] font-semibold uppercase tracking-widest opacity-85">
              {documentLabels[documentType]}
            </p>
            <p className="text-xs font-bold">ORDEM DE SERVIÇO Nº {displayOrderNumber}</p>
          </div>
        </header>

        <div className="mt-2.5 space-y-2 text-[11px] leading-snug text-slate-900">
          <div className="space-y-0.5 border-b border-dashed border-slate-300 pb-2">
            <p>
              <strong>Cliente:</strong> {customer.name}
            </p>
            {customer.document && (
              <p>
                <strong>CPF/CNPJ:</strong> {customer.document}
              </p>
            )}
            <p>
              <strong>Contato:</strong> {contactPhone}
            </p>
            <p>
              <strong>Entrada:</strong> {formatEntryDate(order.created_at)} · <strong>Status:</strong> {order.statusName}
            </p>
            <p>
              <strong>Atendente / Téc.:</strong> {attendantDisplay}
            </p>
          </div>

          <div className="space-y-0.5 border-b border-dashed border-slate-300 pb-2">
            <p>
              <strong>Equipamento:</strong> {order.equipment_name}
            </p>
            <p>
              <strong>Marca / Modelo:</strong> {[order.brand_name, order.model_name].filter(Boolean).join(" ") || "—"}
            </p>
            <p>
              <strong>Série / IMEI:</strong> {serialAndImei}
            </p>
            {order.accessories && (
              <p>
                <strong>Acessórios:</strong> {order.accessories}
              </p>
            )}
            {order.visible_damage && (
              <p>
                <strong>Avarias:</strong> {order.visible_damage}
              </p>
            )}
            <p>
              <strong>Defeito relatado:</strong> {order.reported_defect}
            </p>
            {order.general_notes && (
              <p>
                <strong>Obs. gerais:</strong> {order.general_notes}
              </p>
            )}
          </div>

          {showItemsSection && (
            <div className="space-y-1 border-b border-dashed border-slate-300 pb-2">
              {services.length > 0 && (
                <div>
                  <p className="font-bold uppercase text-[10px]">Serviços</p>
                  {services.map((item) => (
                    <div key={item.id} className="flex justify-between gap-2 text-[10px]">
                      <span>
                        {Number(item.quantity)}× {item.description}
                      </span>
                      <span className="tabular-nums font-medium">{formatCurrency(item.total)}</span>
                    </div>
                  ))}
                </div>
              )}
              {parts.length > 0 && (
                <div>
                  <p className="font-bold uppercase text-[10px]">Peças</p>
                  {parts.map((item) => (
                    <div key={item.id} className="flex justify-between gap-2 text-[10px]">
                      <span>
                        {Number(item.quantity)}× {item.product_name}
                      </span>
                      <span className="tabular-nums font-medium">{formatCurrency(item.total)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-0.5 border-b border-dashed border-slate-300 pb-2 text-right tabular-nums">
            <p>Total O.S.: {formatCurrency(totalValue)}</p>
            {discountValue > 0 && <p>Desconto: - {formatCurrency(discountValue)}</p>}
            {advanceValue > 0 && <p>Adiantamento: - {formatCurrency(advanceValue)}</p>}
            <p className="text-xs font-bold">Total a pagar: {formatCurrency(amountDue)}</p>
          </div>

          <p className="text-[9.5px] leading-relaxed text-slate-700">
            {DEFAULT_WARRANTY_TEXT}
            {order.warranty_until ? ` Garantia válida até ${formatDate(order.warranty_until)}.` : ""}
          </p>

          <div className="pt-5 text-center text-[10px]">
            <div className="border-t border-dashed border-slate-500 pt-1">Assinatura Cliente</div>
          </div>

          <p className="pt-1 text-center text-[9px] text-slate-500">
            Data da impressão: {printedAt} · {displayOrderNumber}
          </p>
        </div>
      </article>
    );
  }

  return (
    <article className={`print-sheet relative overflow-hidden ${paperClasses.A4}`}>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 hidden items-center justify-center print:flex"
      >
        <MhLogo variant="mark" size={260} className="opacity-[0.04]" />
      </div>
      <div className="relative">
        <ServiceOrderViaSection
        via="INTERNA"
        organization={organization}
        unitInfo={unitInfo}
        customer={customer}
        address={address}
        order={order}
        services={services}
        parts={parts}
        documentType={documentType}
        contactPhone={contactPhone}
        serialAndImei={serialAndImei}
        voltageAndColor={voltageAndColor}
        attendantDisplay={attendantDisplay}
        totalValue={totalValue}
        discountValue={discountValue}
        advanceValue={advanceValue}
        amountDue={amountDue}
        showItemsSection={showItemsSection}
      />

      {/* Linha de corte entre Via Interna e Via Cliente */}
      <div className="my-3.5 space-y-1">
        <div className="flex items-center justify-between text-[9px] font-medium text-slate-600">
          <span>
            <strong>Via Interna</strong> · Data da impressão: {printedAt}
          </span>
          <span className="uppercase tracking-wider text-slate-400">Controle da Assistência</span>
        </div>
        <div className="relative flex items-center py-0.5">
          <div className="w-full border-t border-dashed border-slate-400" />
          <span className="absolute left-1/2 -translate-x-1/2 bg-white px-2 text-slate-400">
            <Scissors className="h-3 w-3" />
          </span>
        </div>
        <div className="flex items-center justify-between text-[9px] font-medium text-slate-600">
          <span>
            <strong>Via Cliente</strong> · Data da impressão: {printedAt}
          </span>
          <span className="uppercase tracking-wider text-slate-400">Comprovante do Cliente</span>
        </div>
      </div>

      <ServiceOrderViaSection
        via="CLIENTE"
        organization={organization}
        unitInfo={unitInfo}
        customer={customer}
        address={address}
        order={order}
        services={services}
        parts={parts}
        documentType={documentType}
        contactPhone={contactPhone}
        serialAndImei={serialAndImei}
        voltageAndColor={voltageAndColor}
        attendantDisplay={attendantDisplay}
        totalValue={totalValue}
        discountValue={discountValue}
        advanceValue={advanceValue}
        amountDue={amountDue}
        showItemsSection={showItemsSection}
      />
      </div>
    </article>
  );
}

function ServiceOrderViaSection({
  via,
  organization,
  unitInfo,
  customer,
  address,
  order,
  services,
  parts,
  documentType,
  contactPhone,
  serialAndImei,
  voltageAndColor,
  attendantDisplay,
  totalValue,
  discountValue,
  advanceValue,
  amountDue,
  showItemsSection,
}: {
  via: "INTERNA" | "CLIENTE";
  organization: PrintOrganization;
  unitInfo?: PrintUnitInfo;
  customer: PrintCustomer;
  address: PrintCustomerAddress;
  order: PrintOrderData;
  services: PrintOrderItem[];
  parts: PrintOrderItem[];
  documentType: PrintDocumentType;
  contactPhone: string;
  serialAndImei: string;
  voltageAndColor: string;
  attendantDisplay: string;
  totalValue: number;
  discountValue: number;
  advanceValue: number;
  amountDue: number;
  showItemsSection: boolean;
}) {
  const isInternal = via === "INTERNA";
  const streetFull = [address?.street, address?.complement].filter(Boolean).join(" · ") || "—";
  const subtitleParts = [
    unitInfo?.tagline || MH_BRAND.tagline,
    organization.legal_name,
    organization.document ? `CNPJ: ${organization.document}` : null,
    unitInfo?.stateRegistration ? `IE: ${unitInfo.stateRegistration}` : null,
  ].filter(Boolean);
  const contactLine = [unitInfo?.address, organization.phone, organization.email].filter(Boolean).join(" · ");

  return (
    <section aria-label={isInternal ? "Via Interna" : "Via Cliente"} className="space-y-2 text-slate-900">
      {/* Cabeçalho moderno espelhando a estrutura do modelo */}
      <header className="flex items-stretch gap-3 rounded-lg border border-slate-300 bg-slate-50/70 px-3 py-2">
        <div className="flex w-16 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white p-1.5">
          {organization.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={organization.logo_url} alt={organization.name} className="max-h-12 max-w-full object-contain" />
          ) : (
            <MhLogo variant="mono" size={48} />
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col justify-center">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h1 className="text-sm font-extrabold uppercase tracking-tight text-slate-900">{organization.name}</h1>
              {subtitleParts.length > 0 && (
                <p className="text-[9.5px] font-medium text-slate-700">{subtitleParts.join(" · ")}</p>
              )}
              {contactLine && <p className="text-[9.5px] text-slate-600">{contactLine}</p>}
            </div>

            {isInternal && (
              <div className="flex flex-col items-end gap-1">
                <span className="rounded bg-slate-900 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">
                  ORDEM DE SERVIÇO Nº: {order.number}
                </span>
                <span className="text-[8.5px] font-semibold uppercase tracking-wide text-slate-500">
                  {documentLabels[documentType]} · {order.statusName}
                </span>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Grade estruturada de dados */}
      <div className="overflow-hidden rounded-lg border border-slate-300 bg-white">
        {isInternal ? (
          <>
            {/* Linha 1: Cliente, CPF/CNPJ, Celular */}
            <div className="grid grid-cols-12 divide-x divide-slate-200 border-b border-slate-200">
              <Cell label="CLIENTE" value={customer.name} className="col-span-6 font-semibold" />
              <Cell label="CNPJ / CPF" value={customer.document} className="col-span-3" />
              <Cell label="CELULAR / CONTATO" value={contactPhone} className="col-span-3" />
            </div>

            {/* Linha 2: CEP, Endereço, Nº */}
            <div className="grid grid-cols-12 divide-x divide-slate-200 border-b border-slate-200">
              <Cell label="CEP" value={address?.zip_code} className="col-span-3" />
              <Cell label="ENDEREÇO" value={streetFull} className="col-span-7" />
              <Cell label="Nº" value={address?.number} className="col-span-2" />
            </div>

            {/* Linha 3: Bairro, Cidade, Estado */}
            <div className="grid grid-cols-12 divide-x divide-slate-200 border-b border-slate-200">
              <Cell label="BAIRRO" value={address?.neighborhood} className="col-span-4" />
              <Cell label="CIDADE" value={address?.city} className="col-span-6" />
              <Cell label="ESTADO" value={address?.state} className="col-span-2" />
            </div>
          </>
        ) : (
          /* Na Via Cliente: faixa com Cliente à esquerda e Nº da OS à direita, igual ao PDF */
          <div className="grid grid-cols-12 items-center divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/60">
            <Cell label="CLIENTE" value={customer.name} className="col-span-7 font-semibold" />
            <div className="col-span-5 flex items-center justify-between px-2.5 py-1.5">
              <div>
                <p className="text-[7.5px] font-bold uppercase tracking-wider text-slate-500">ORDEM DE SERVIÇO Nº</p>
                <p className="text-xs font-extrabold text-slate-900">{order.number}</p>
              </div>
              <span className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-slate-700">
                {order.statusName}
              </span>
            </div>
          </div>
        )}

        {/* Linha 4: Data entrada & Atendente */}
        <div className="grid grid-cols-12 divide-x divide-slate-200 border-b border-slate-200">
          <Cell label="DATA ENTRADA" value={formatEntryDate(order.created_at)} className="col-span-4" />
          <Cell label="ATENDENTE" value={attendantDisplay} className="col-span-8" />
        </div>

        {/* Linha 5: Equipamento, Marca, Modelo */}
        <div className="grid grid-cols-12 divide-x divide-slate-200 border-b border-slate-200">
          <Cell label="EQUIPAMENTO" value={order.equipment_name} className="col-span-4 font-semibold" />
          <Cell label="MARCA" value={order.brand_name} className="col-span-4" />
          <Cell label="MODELO" value={order.model_name} className="col-span-4" />
        </div>

        {/* Linha 6: Voltagem/Cor, Série/IMEI, NF */}
        <div className="grid grid-cols-12 divide-x divide-slate-200 border-b border-slate-200">
          <Cell label="VOLTAGEM / COR" value={voltageAndColor} className="col-span-4" />
          <Cell label="Nº DE SÉRIE / IMEI" value={serialAndImei} className="col-span-5" />
          <Cell label="NF" value={order.invoice_number} className="col-span-3" />
        </div>

        {/* Linha 7: Acessórios */}
        <div className="border-b border-slate-200">
          <Cell label="ACESSÓRIO(S)" value={order.accessories} />
        </div>

        {/* Linha 8: Avarias (+ Diagrama visual na Via Interna) */}
        {isInternal ? (
          <div className="grid grid-cols-12 divide-x divide-slate-200 border-b border-slate-200">
            <Cell
              label="AVARIAS (Riscos, Amassados, Etc.)"
              value={order.visible_damage}
              className="col-span-7 min-h-[64px]"
            />
            <div className="col-span-5 flex items-center justify-center bg-slate-50/40 px-2 py-1">
              <DeviceInspectionDiagram />
            </div>
          </div>
        ) : (
          <div className="border-b border-slate-200">
            <Cell label="AVARIAS (Riscos, Amassados, Etc.)" value={order.visible_damage} />
          </div>
        )}

        {/* Linha 9: Defeito relatado */}
        <div className="border-b border-slate-200">
          <Cell label="DEFEITO RELATADO" value={order.reported_defect} className="font-medium" />
        </div>

        {/* Linha 10: Observações gerais + Totais */}
        <div className="grid grid-cols-12 divide-x divide-slate-200">
          <Cell
            label="OBSERVAÇÕES GERAIS (SENHAS, ETC.)"
            value={order.general_notes}
            className="col-span-6 whitespace-pre-wrap"
          />
          <div className="col-span-6 grid grid-cols-3 divide-x divide-slate-200 bg-slate-50/60 tabular-nums">
            <Cell label="TOTAL DA O.S." value={formatCurrency(totalValue)} className="text-right" />
            <Cell label="DESCONTO" value={formatCurrency(discountValue)} className="text-right" />
            <Cell
              label={advanceValue > 0 ? "RESTANTE A PAGAR" : "TOTAL A PAGAR"}
              value={formatCurrency(amountDue)}
              className="text-right font-bold"
            />
          </div>
        </div>

        {/* Detalhamento compacto de serviços e peças quando aplicável */}
        {showItemsSection && (
          <div className="border-t border-slate-200 bg-slate-50/40 px-2.5 py-1.5 text-[9px]">
            <p className="mb-1 text-[7.5px] font-bold uppercase tracking-wider text-slate-500">
              Itens do {documentLabels[documentType]}
            </p>
            <div className="grid gap-1 sm:grid-cols-2">
              {services.map((item) => (
                <div key={item.id} className="flex justify-between gap-2 text-slate-800">
                  <span className="truncate">
                    [Serv.] {Number(item.quantity)}× {item.description}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">{formatCurrency(item.total)}</span>
                </div>
              ))}
              {parts.map((item) => (
                <div key={item.id} className="flex justify-between gap-2 text-slate-800">
                  <span className="truncate">
                    [Peça] {Number(item.quantity)}× {item.product_name}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">{formatCurrency(item.total)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Termo de garantia + Assinatura do cliente */}
      <footer className="space-y-3 pt-0.5">
        <p className="text-[8.5px] leading-snug text-slate-700">
          {DEFAULT_WARRANTY_TEXT}
          {order.warranty_until ? ` Garantia válida até ${formatDate(order.warranty_until)}.` : ""}
        </p>

        <div className="flex items-end justify-end pt-3">
          <div className="w-64 text-center">
            <div className="border-t border-dashed border-slate-500 pt-1 text-[9px] font-semibold text-slate-700">
              Assinatura Cliente
            </div>
          </div>
        </div>
      </footer>
    </section>
  );
}

function Cell({ label, value, className = "" }: { label: string; value?: unknown; className?: string }) {
  const display = value !== null && value !== undefined && String(value).trim() !== "" ? String(value) : "—";
  return (
    <div className={`px-2 py-1 ${className}`}>
      <p className="text-[7.5px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
      <p className="mt-0.5 text-[10px] leading-tight text-slate-900">{display}</p>
    </div>
  );
}

function DeviceInspectionDiagram() {
  return (
    <svg
      viewBox="0 0 240 66"
      className="h-14 w-full max-w-[230px] text-slate-500"
      role="img"
      aria-label="Diagrama de padrão de desbloqueio e inspeção do aparelho"
    >
      {/* Matriz 3x3 padrão de desbloqueio */}
      <rect x="4" y="4" width="60" height="58" rx="4" fill="none" stroke="currentColor" strokeWidth="1" strokeOpacity="0.4" />
      {[18, 34, 50].map((cx) =>
        [17, 33, 49].map((cy) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="2.2" fill="currentColor" />),
      )}

      {/* Frente do aparelho */}
      <rect x="76" y="5" width="32" height="56" rx="4" fill="#fff" stroke="currentColor" strokeWidth="1.2" />
      <rect x="79" y="10" width="26" height="44" rx="1.5" fill="none" stroke="currentColor" strokeWidth="0.8" strokeOpacity="0.5" />
      <line x1="88" y1="7.5" x2="96" y2="7.5" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
      <circle cx="92" cy="57.5" r="1.8" fill="none" stroke="currentColor" strokeWidth="0.9" />

      {/* Lateral direita */}
      <rect x="116" y="6" width="8" height="54" rx="2.5" fill="#fff" stroke="currentColor" strokeWidth="1.1" />
      <line x1="124" y1="18" x2="124" y2="25" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <line x1="124" y1="28" x2="124" y2="33" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />

      {/* Traseira do aparelho */}
      <rect x="132" y="5" width="32" height="56" rx="4" fill="#fff" stroke="currentColor" strokeWidth="1.2" />
      <rect x="136" y="9" width="11" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="0.9" />
      <circle cx="141.5" cy="13.5" r="2" fill="none" stroke="currentColor" strokeWidth="0.9" />
      <circle cx="141.5" cy="19.5" r="1.5" fill="currentColor" fillOpacity="0.5" />

      {/* Lateral esquerda */}
      <rect x="172" y="6" width="8" height="54" rx="2.5" fill="#fff" stroke="currentColor" strokeWidth="1.1" />

      {/* Topo / Base */}
      <rect x="188" y="10" width="44" height="12" rx="3" fill="#fff" stroke="currentColor" strokeWidth="1.1" />
      <circle cx="195" cy="16" r="1.5" fill="none" stroke="currentColor" strokeWidth="0.9" />
      <rect x="205" y="14.5" width="10" height="3" rx="1" fill="none" stroke="currentColor" strokeWidth="0.8" />

      <rect x="188" y="42" width="44" height="12" rx="3" fill="#fff" stroke="currentColor" strokeWidth="1.1" />
      <rect x="204" y="46.5" width="12" height="3" rx="1" fill="none" stroke="currentColor" strokeWidth="0.8" />
    </svg>
  );
}

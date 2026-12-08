"use client";

import { useActionState, useMemo, useState } from "react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/utils";
import { createServiceOrder } from "./actions";
import type { ServiceCatalogOption } from "./catalog-actions";
import { CustomerCombobox } from "./customer-combobox";
import type { CustomerOption } from "./customer-search";

type Option = { id: string; name: string };
export type ServiceOrderProductOption = {
  id: string;
  name: string;
  sku: string;
  sale_price: number | string;
  stock: number | string;
};

type ServiceDraftRow = {
  localId: string;
  serviceId: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  warrantyDays: string;
};

type PartDraftRow = {
  localId: string;
  productId: string;
  quantity: string;
  unitPrice: string;
  discount: string;
};

const initialState: { error?: string } = {};

function createBlankServiceRow(): ServiceDraftRow {
  return {
    localId: crypto.randomUUID(),
    serviceId: "",
    description: "",
    quantity: "1",
    unitPrice: "",
    discount: "0",
    warrantyDays: "90",
  };
}

function createBlankPartRow(): PartDraftRow {
  return {
    localId: crypto.randomUUID(),
    productId: "",
    quantity: "1",
    unitPrice: "",
    discount: "0",
  };
}

function calcLineTotal(qtyRaw: string, priceRaw: string, discountRaw: string): number {
  const qty = Number(qtyRaw);
  const price = Number(priceRaw);
  const discount = Number(discountRaw || 0);
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) return 0;
  const safeDiscount = Number.isFinite(discount) && discount > 0 ? discount : 0;
  return Math.max(0, Math.round((qty * price - safeDiscount) * 100) / 100);
}

export function ServiceOrderForm({
  customers,
  technicians,
  serviceCatalog = [],
  products = [],
}: {
  customers: CustomerOption[];
  technicians: Option[];
  serviceCatalog?: ServiceCatalogOption[];
  products?: ServiceOrderProductOption[];
}) {
  const [state, action, pending] = useActionState(createServiceOrder, initialState);
  const [servicesOpen, setServicesOpen] = useState(false);
  const [partsOpen, setPartsOpen] = useState(false);
  const [services, setServices] = useState<ServiceDraftRow[]>([]);
  const [parts, setParts] = useState<PartDraftRow[]>([]);
  const [catalogSearch, setCatalogSearch] = useState("");

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return serviceCatalog;
    return serviceCatalog.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        (item.description ?? "").toLowerCase().includes(q),
    );
  }, [serviceCatalog, catalogSearch]);

  const servicesSubtotal = useMemo(
    () =>
      services.reduce(
        (sum, row) => sum + calcLineTotal(row.quantity, row.unitPrice, row.discount),
        0,
      ),
    [services],
  );

  const partsSubtotal = useMemo(
    () =>
      parts.reduce(
        (sum, row) => sum + calcLineTotal(row.quantity, row.unitPrice, row.discount),
        0,
      ),
    [parts],
  );

  const estimatedTotal = Math.round((servicesSubtotal + partsSubtotal) * 100) / 100;

  const serializedServices = useMemo(
    () =>
      JSON.stringify(
        services.map((row) => ({
          serviceId: row.serviceId,
          description: row.description,
          quantity: row.quantity,
          unitPrice: row.unitPrice,
          discount: row.discount,
          warrantyDays: row.warrantyDays,
        })),
      ),
    [services],
  );

  const serializedParts = useMemo(
    () =>
      JSON.stringify(
        parts.map((row) => ({
          productId: row.productId,
          quantity: row.quantity,
          unitPrice: row.unitPrice,
          discount: row.discount,
        })),
      ),
    [parts],
  );

  function toggleServices() {
    setServicesOpen((prev) => {
      const next = !prev;
      if (next && services.length === 0) {
        setServices([createBlankServiceRow()]);
      }
      return next;
    });
  }

  function toggleParts() {
    setPartsOpen((prev) => {
      const next = !prev;
      if (next && parts.length === 0) {
        setParts([createBlankPartRow()]);
      }
      return next;
    });
  }

  function updateServiceRow(localId: string, patch: Partial<ServiceDraftRow>) {
    setServices((prev) =>
      prev.map((row) => (row.localId === localId ? { ...row, ...patch } : row)),
    );
  }

  function handleSelectCatalogService(localId: string, catalogId: string) {
    if (!catalogId) {
      updateServiceRow(localId, { serviceId: "" });
      return;
    }
    const found = serviceCatalog.find((item) => item.id === catalogId);
    if (!found) return;
    updateServiceRow(localId, {
      serviceId: found.id,
      description: found.description?.trim() ? `${found.name} — ${found.description.trim()}` : found.name,
      unitPrice: Number(found.price).toFixed(2),
      warrantyDays: String(found.warranty_days),
    });
  }

  function updatePartRow(localId: string, patch: Partial<PartDraftRow>) {
    setParts((prev) =>
      prev.map((row) => (row.localId === localId ? { ...row, ...patch } : row)),
    );
  }

  function handleSelectPartProduct(localId: string, productId: string) {
    if (!productId) {
      updatePartRow(localId, { productId: "", unitPrice: "" });
      return;
    }
    const product = products.find((p) => p.id === productId);
    if (!product) return;
    updatePartRow(localId, {
      productId: product.id,
      unitPrice: Number(product.sale_price ?? 0).toFixed(2),
    });
  }

  return (
    <form action={action} className="space-y-7">
      <input type="hidden" name="servicesJson" value={serializedServices} />
      <input type="hidden" name="partsJson" value={serializedParts} />

      <section>
        <h2 className="font-semibold">Cliente e equipamento</h2>
        <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <div className="text-sm font-medium">
            <span>Cliente</span>
            <CustomerCombobox name="customerId" initialCustomers={customers} required />
          </div>
          <Field name="equipmentName" label="Equipamento" required placeholder="Ex.: Smartphone" />
          <Field name="brandName" label="Marca" />
          <Field name="modelName" label="Modelo" />
          <Field name="serialNumber" label="Número de série" />
          <Field name="imei" label="IMEI" />
          <Field name="color" label="Cor" />
          <Field name="voltage" label="Voltagem" />
          <Field name="invoiceNumber" label="Nota fiscal" />
          <label className="text-sm font-medium">
            Técnico responsável
            <select name="assignedTechnicianId" className="mt-2 h-10 w-full rounded-lg border bg-white px-3">
              <option value="">Não definido</option>
              {technicians.map((technician) => (
                <option key={technician.id} value={technician.id}>
                  {technician.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium">
            Previsão de entrega
            <Input className="mt-2" name="estimatedDeliveryAt" type="datetime-local" />
          </label>
        </div>
      </section>

      <section>
        <h2 className="font-semibold">Condição de entrada</h2>
        <div className="mt-4 grid gap-5 sm:grid-cols-2">
          <TextArea name="reportedDefect" label="Defeito relatado" required />
          <TextArea name="visibleDamage" label="Avarias visíveis" />
          <TextArea name="accessories" label="Acessórios entregues" />
          <TextArea name="generalNotes" label="Observações gerais" />
          <TextArea
            name="accessInstructions"
            label="Senha ou padrão de acesso"
            hint="Visível somente para perfis autorizados."
          />
        </div>
      </section>

      {/* Seção recolhível opcional: Serviços */}
      <section className="border-border rounded-xl border">
        <button
          type="button"
          onClick={toggleServices}
          aria-expanded={servicesOpen}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold"
        >
          <span>
            Adicionar serviços (opcional)
            {services.length > 0 && servicesSubtotal > 0 && (
              <span className="text-primary ml-2 text-xs font-bold tabular-nums">
                {formatCurrency(servicesSubtotal)}
              </span>
            )}
          </span>
          <ChevronDown
            className={`text-muted h-4 w-4 transition ${servicesOpen ? "rotate-180" : ""}`}
          />
        </button>

        {servicesOpen && (
          <div className="border-border space-y-4 border-t p-4">
            {serviceCatalog.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Input
                  type="search"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Filtrar serviços do catálogo..."
                  className="h-9 max-w-xs text-xs"
                />
                <span className="text-muted text-xs">
                  {filteredCatalog.length} serviço(s) no catálogo
                </span>
              </div>
            )}

            {services.map((row, index) => (
              <div key={row.localId} className="border-border bg-surface/50 space-y-3 rounded-lg border p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted text-xs font-semibold uppercase">
                    Serviço #{index + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setServices((prev) => prev.filter((item) => item.localId !== row.localId))
                    }
                    aria-label={`Remover serviço ${index + 1}`}
                    className="rounded p-1 text-red-400 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                {serviceCatalog.length > 0 && (
                  <label className="block text-xs font-medium">
                    Serviço do catálogo
                    <select
                      value={row.serviceId}
                      onChange={(e) => handleSelectCatalogService(row.localId, e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border bg-white px-3 text-sm"
                    >
                      <option value="">Outro (digitar manualmente)</option>
                      {filteredCatalog.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} — {formatCurrency(item.price)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="block text-xs font-medium">
                  Descrição
                  <Input
                    className="mt-1"
                    value={row.description}
                    onChange={(e) => updateServiceRow(row.localId, { description: e.target.value })}
                    placeholder="Ex.: Troca de tela, manutenção preventiva"
                  />
                </label>

                <div className="grid gap-3 sm:grid-cols-4">
                  <label className="text-xs font-medium">
                    Qtd.
                    <Input
                      className="mt-1"
                      type="number"
                      min="0.001"
                      step="0.001"
                      value={row.quantity}
                      onChange={(e) => updateServiceRow(row.localId, { quantity: e.target.value })}
                    />
                  </label>
                  <label className="text-xs font-medium">
                    Valor unitário (R$)
                    <Input
                      className="mt-1"
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.unitPrice}
                      onChange={(e) => updateServiceRow(row.localId, { unitPrice: e.target.value })}
                      placeholder="0.00"
                    />
                  </label>
                  <label className="text-xs font-medium">
                    Desconto (R$)
                    <Input
                      className="mt-1"
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.discount}
                      onChange={(e) => updateServiceRow(row.localId, { discount: e.target.value })}
                    />
                  </label>
                  <label className="text-xs font-medium">
                    Garantia (dias)
                    <Input
                      className="mt-1"
                      type="number"
                      min="0"
                      max="3650"
                      step="1"
                      value={row.warrantyDays}
                      onChange={(e) =>
                        updateServiceRow(row.localId, { warrantyDays: e.target.value })
                      }
                    />
                  </label>
                </div>
              </div>
            ))}

            <Button
              type="button"
              variant="secondary"
              disabled={services.length >= 30}
              onClick={() => setServices((prev) => [...prev, createBlankServiceRow()])}
            >
              <Plus className="h-4 w-4" />
              Adicionar linha de serviço
            </Button>
          </div>
        )}
      </section>

      {/* Seção recolhível opcional: Peças */}
      <section className="border-border rounded-xl border">
        <button
          type="button"
          onClick={toggleParts}
          aria-expanded={partsOpen}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold"
        >
          <span>
            Adicionar peças (opcional)
            {parts.length > 0 && partsSubtotal > 0 && (
              <span className="text-primary ml-2 text-xs font-bold tabular-nums">
                {formatCurrency(partsSubtotal)}
              </span>
            )}
          </span>
          <ChevronDown
            className={`text-muted h-4 w-4 transition ${partsOpen ? "rotate-180" : ""}`}
          />
        </button>

        {partsOpen && (
          <div className="border-border space-y-4 border-t p-4">
            {products.length === 0 ? (
              <p className="text-muted text-xs">
                Nenhuma peça com saldo em estoque disponível nesta unidade.
              </p>
            ) : (
              <>
                {parts.map((row, index) => {
                  const selectedProduct = products.find((p) => p.id === row.productId);
                  const stockNum = Number(selectedProduct?.stock ?? 0);
                  const qtyNum = Number(row.quantity || 0);
                  const lowStock = Boolean(selectedProduct && qtyNum > stockNum);

                  return (
                    <div key={row.localId} className="border-border bg-surface/50 space-y-3 rounded-lg border p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted text-xs font-semibold uppercase">
                          Peça #{index + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setParts((prev) => prev.filter((item) => item.localId !== row.localId))
                          }
                          aria-label={`Remover peça ${index + 1}`}
                          className="rounded p-1 text-red-400 hover:bg-red-500/10"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <label className="block text-xs font-medium">
                        Peça
                        <select
                          value={row.productId}
                          onChange={(e) => handleSelectPartProduct(row.localId, e.target.value)}
                          className="mt-1 h-10 w-full rounded-lg border bg-white px-3 text-sm"
                        >
                          <option value="">Selecione uma peça</option>
                          {products.map((product) => (
                            <option key={product.id} value={product.id}>
                              {product.sku} · {product.name} · saldo {product.stock}
                            </option>
                          ))}
                        </select>
                      </label>

                      <div className="grid gap-3 sm:grid-cols-3">
                        <label className="text-xs font-medium">
                          Qtd.
                          <Input
                            className="mt-1"
                            type="number"
                            min="0.001"
                            step="0.001"
                            value={row.quantity}
                            onChange={(e) => updatePartRow(row.localId, { quantity: e.target.value })}
                          />
                        </label>
                        <label className="text-xs font-medium">
                          Valor unitário (R$)
                          <Input
                            className="mt-1"
                            type="number"
                            min="0"
                            step="0.01"
                            value={row.unitPrice}
                            onChange={(e) => updatePartRow(row.localId, { unitPrice: e.target.value })}
                            placeholder="0.00"
                          />
                        </label>
                        <label className="text-xs font-medium">
                          Desconto (R$)
                          <Input
                            className="mt-1"
                            type="number"
                            min="0"
                            step="0.01"
                            value={row.discount}
                            onChange={(e) => updatePartRow(row.localId, { discount: e.target.value })}
                          />
                        </label>
                      </div>

                      {lowStock && (
                        <p className="text-xs text-amber-400">
                          Atenção: quantidade solicitada ({qtyNum}) excede o saldo atual ({stockNum}).
                        </p>
                      )}
                    </div>
                  );
                })}

                <Button
                  type="button"
                  variant="secondary"
                  disabled={parts.length >= 30}
                  onClick={() => setParts((prev) => [...prev, createBlankPartRow()])}
                >
                  <Plus className="h-4 w-4" />
                  Adicionar linha de peça
                </Button>
                <p className="text-muted text-xs">
                  A peça é conferida agora e baixada do estoque somente quando a O.S. for faturada.
                </p>
              </>
            )}
          </div>
        )}
      </section>

      {(servicesSubtotal > 0 || partsSubtotal > 0) && (
        <div className="border-border bg-surface/60 grid gap-3 rounded-xl border p-4 text-sm sm:grid-cols-3">
          <div>
            <span className="text-muted block text-xs">Subtotal serviços</span>
            <strong className="tabular-nums">{formatCurrency(servicesSubtotal)}</strong>
          </div>
          <div>
            <span className="text-muted block text-xs">Subtotal peças</span>
            <strong className="tabular-nums">{formatCurrency(partsSubtotal)}</strong>
          </div>
          <div>
            <span className="text-muted block text-xs">Total estimado da O.S.</span>
            <strong className="text-primary text-base tabular-nums">
              {formatCurrency(estimatedTotal)}
            </strong>
          </div>
        </div>
      )}

      <label className="flex items-center gap-3 text-sm font-medium">
        <input name="isWarranty" type="checkbox" className="h-4 w-4 rounded border" />
        Atendimento em garantia
      </label>

      {state.error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {state.error}
        </p>
      )}

      <div className="flex justify-end">
        <Button disabled={pending}>{pending ? "Abrindo O.S.…" : "Abrir ordem de serviço"}</Button>
      </div>
    </form>
  );
}

function Field({
  name,
  label,
  required,
  placeholder,
}: {
  name: string;
  label: string;
  required?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="text-sm font-medium">
      {label}
      <Input className="mt-2" name={name} required={required} placeholder={placeholder} />
    </label>
  );
}

function TextArea({
  name,
  label,
  required,
  hint,
}: {
  name: string;
  label: string;
  required?: boolean;
  hint?: string;
}) {
  return (
    <label className="text-sm font-medium">
      {label}
      <textarea
        name={name}
        required={required}
        className="mt-2 min-h-28 w-full rounded-lg border bg-white p-3 outline-none focus:border-primary"
      />
      {hint && <span className="text-muted mt-1 block text-xs">{hint}</span>}
    </label>
  );
}

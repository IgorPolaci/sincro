"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Copy,
  GripVertical,
  Loader2,
  MapPin,
  PackageSearch,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDocument } from "@/lib/br-documents";
import type { CustomerInput } from "@/lib/validations/customer";
import { amountCentsToWordsPtBr } from "./amount-in-words";
import {
  checkImeiDuplicateAction,
  createReceiptAction,
  getLastReceiptForDuplicateAction,
  loadCustomerForEditAction,
  searchReceiptCustomersAction,
  searchReceiptProductsAction,
} from "./actions";
import { CustomerQuickDrawer } from "./customer-quick-drawer";
import { todayIsoSaoPaulo } from "./format-receipt-date";
import { normalizeImei, validateImeiLuhn } from "./imei";
import { calculateItemTotalCents, calculateReceiptTotals, formatCentsBrl, reaisToCents } from "./receipt-math";
import { ReceiptSheet } from "./receipt-sheet";
import {
  RECEIPT_CONDITIONS,
  RECEIPT_CONDITION_LABELS,
  RECEIPT_ITEM_KINDS,
  RECEIPT_KIND_LABELS,
  RECEIPT_PAYMENT_LABELS,
  RECEIPT_PAYMENT_METHODS,
  buildDefaultWarrantyText,
  buildReceiptItemDescription,
  type ReceiptItemKind,
  type ReceiptPaymentMethod,
} from "./receipt-text";
import type {
  ImeiDuplicateMatch,
  ReceiptCustomerOption,
  ReceiptDraftItem,
  ReceiptDraftPrefill,
  ReceiptIssuerSnapshot,
  ReceiptPaymentItem,
  ReceiptProductOption,
} from "./types";

const PHONE_BRANDS = [
  "Samsung",
  "Xiaomi",
  "Motorola",
  "Apple",
  "Realme",
  "LG",
  "Positivo",
  "Asus",
  "Infinix",
  "Nokia",
] as const;

const MEMORY_CHIPS: ReadonlyArray<{ label: string; storage: string; ram: string }> = [
  { label: "64GB", storage: "64GB", ram: "" },
  { label: "128GB/4GB", storage: "128GB", ram: "4GB" },
  { label: "128GB/6GB", storage: "128GB", ram: "6GB" },
  { label: "128GB/8GB", storage: "128GB", ram: "8GB" },
  { label: "256GB/8GB", storage: "256GB", ram: "8GB" },
  { label: "256GB/12GB", storage: "256GB", ram: "12GB" },
];

const COLOR_CHIPS = [
  "Preto",
  "Branco",
  "Azul",
  "Verde",
  "Cinza",
  "Dourado",
  "Vermelho",
] as const;

const WARRANTY_CHIPS = [
  { days: 30, label: "30 dias" },
  { days: 90, label: "90 dias" },
  { days: 180, label: "180 dias" },
  { days: 0, label: "Sem garantia" },
] as const;

const DRAFT_STORAGE_KEY = "sincro:receipt-draft:v1";

function createEmptyItem(kind: ReceiptItemKind = "PHONE"): ReceiptDraftItem {
  return {
    localId: crypto.randomUUID(),
    kind,
    description: "",
    brand: "",
    model: "",
    color: "",
    ram: "",
    storage: "",
    imei1: "",
    imei2: "",
    serial: "",
    condition: "NEW",
    quantity: 1,
    unit_price: "",
    discount: "",
    product_id: null,
  };
}

function formatMoneyInput(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "";
  return value.toFixed(2).replace(".", ",");
}

export function ReceiptWorkbench({
  businessUnitId,
  issuerSnapshot,
  initialCustomers,
  initialProducts,
  prefill,
  canCreateCustomer,
  canUpdateCustomer,
}: {
  businessUnitId: string;
  issuerSnapshot: ReceiptIssuerSnapshot;
  initialCustomers: ReceiptCustomerOption[];
  initialProducts: ReceiptProductOption[];
  prefill?: ReceiptDraftPrefill | null;
  canCreateCustomer: boolean;
  canUpdateCustomer: boolean;
}) {
  const router = useRouter();
  const brandDatalistId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, start] = useTransition();

  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [mobileTab, setMobileTab] = useState<"form" | "preview">("form");
  const [serverError, setServerError] = useState<string>();

  // Bloco 1: Cliente
  const [customerMode, setCustomerMode] = useState<"registered" | "walkin">(
    prefill && !prefill.customer && prefill.customer_name ? "walkin" : "registered",
  );
  const [selectedCustomer, setSelectedCustomer] = useState<ReceiptCustomerOption | null>(
    prefill?.customer ?? null,
  );
  const [walkinName, setWalkinName] = useState(
    prefill && !prefill.customer ? prefill.customer_name : "",
  );
  const [walkinDocument, setWalkinDocument] = useState(
    prefill && !prefill.customer ? formatDocument(prefill.customer_document) : "",
  );
  const [walkinPhone, setWalkinPhone] = useState(
    prefill && !prefill.customer ? prefill.customer_phone : "",
  );

  const [customerQuery, setCustomerQuery] = useState("");
  const [customerOptions, setCustomerOptions] = useState<ReceiptCustomerOption[]>(initialCustomers);
  const [customerOpen, setCustomerOpen] = useState(false);
  const [searchingCustomers, setSearchingCustomers] = useState(false);
  const customerSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Gaveta rápida de cliente
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<"create" | "edit">("create");
  const [drawerCustomerId, setDrawerCustomerId] = useState<string | undefined>();
  const [drawerInitial, setDrawerInitial] = useState<Partial<CustomerInput> | undefined>();
  const [loadingDrawerEdit, setLoadingDrawerEdit] = useState(false);

  // Bloco 2: Itens
  const [items, setItems] = useState<ReceiptDraftItem[]>(() => {
    if (prefill?.items && prefill.items.length > 0) {
      return prefill.items.map((item) => ({ ...item, localId: crypto.randomUUID() }));
    }
    return [createEmptyItem("PHONE")];
  });
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [imeiDuplicates, setImeiDuplicates] = useState<Record<string, ImeiDuplicateMatch[]>>({});
  const [productPickerIndex, setProductPickerIndex] = useState<number | null>(null);
  const [productQuery, setProductQuery] = useState("");
  const [productOptions, setProductOptions] = useState<ReceiptProductOption[]>(initialProducts);
  const [searchingProducts, setSearchingProducts] = useState(false);

  // Bloco 3: Pagamento
  const [discountStr, setDiscountStr] = useState(() =>
    prefill?.discount && prefill.discount > 0 ? formatMoneyInput(prefill.discount) : "",
  );
  const [paymentMode, setPaymentMode] = useState<"SINGLE" | "MIXED">(() =>
    prefill?.payments && prefill.payments.length > 1 ? "MIXED" : "SINGLE",
  );
  const [singleMethod, setSingleMethod] = useState<ReceiptPaymentMethod>(() =>
    prefill?.payments?.[0]?.method ?? "PIX",
  );
  const [singleInstallments, setSingleInstallments] = useState<number>(() =>
    prefill?.payments?.[0]?.installments ?? 1,
  );
  const [mixedPayments, setMixedPayments] = useState<
    Array<{ localId: string; method: ReceiptPaymentMethod; amountStr: string; installments: number }>
  >(() => {
    if (prefill?.payments && prefill.payments.length > 1) {
      return prefill.payments.map((p) => ({
        localId: crypto.randomUUID(),
        method: p.method,
        amountStr: formatMoneyInput(p.amount),
        installments: p.installments ?? 1,
      }));
    }
    return [
      { localId: crypto.randomUUID(), method: "PIX", amountStr: "", installments: 1 },
      { localId: crypto.randomUUID(), method: "CASH", amountStr: "", installments: 1 },
    ];
  });
  const [cashReceivedStr, setCashReceivedStr] = useState("");
  const [customAmountWords, setCustomAmountWords] = useState<string | null>(null);

  // Bloco 4: Garantia e fechamento
  const [warrantyDays, setWarrantyDays] = useState<number>(() => prefill?.warranty_days ?? 90);
  const [warrantyText, setWarrantyText] = useState<string>(() =>
    prefill?.warranty_text !== undefined
      ? prefill.warranty_text
      : buildDefaultWarrantyText(90),
  );
  const [issuedOn, setIssuedOn] = useState<string>(() => todayIsoSaoPaulo());
  const [city, setCity] = useState<string>(() => prefill?.city || "Maringá/PR");
  const [showSignatures, setShowSignatures] = useState<boolean>(
    () => prefill?.show_signatures ?? false,
  );
  const [notes, setNotes] = useState<string>(() => prefill?.notes ?? "");
  const [sourceMeta, setSourceMeta] = useState<{
    source_type: "SERVICE_ORDER" | "SALE" | null;
    source_id: string | null;
  }>(() => ({
    source_type: prefill?.source_type ?? null,
    source_id: prefill?.source_id ?? null,
  }));

  // Cálculos em centavos inteiros
  const discountCents = reaisToCents(discountStr);
  const parsedItemsForTotals = useMemo(
    () =>
      items.map((item) => ({
        quantity: Number(item.quantity) || 0,
        unitPriceCents: reaisToCents(item.unit_price),
        discountCents: reaisToCents(item.discount),
      })),
    [items],
  );

  const effectivePayments: ReceiptPaymentItem[] = useMemo(() => {
    const subtotalCents = parsedItemsForTotals.reduce(
      (acc, i) => acc + calculateItemTotalCents(i),
      0,
    );
    const totalCents = Math.max(0, subtotalCents - discountCents);

    if (paymentMode === "SINGLE") {
      return [
        {
          method: singleMethod,
          amount: totalCents / 100,
          installments: singleMethod === "CREDIT_CARD" ? singleInstallments : null,
        },
      ];
    }

    return mixedPayments.map((p) => ({
      method: p.method,
      amount: reaisToCents(p.amountStr) / 100,
      installments: p.method === "CREDIT_CARD" ? p.installments : null,
    }));
  }, [parsedItemsForTotals, discountCents, paymentMode, singleMethod, singleInstallments, mixedPayments]);

  const totals = useMemo(
    () =>
      calculateReceiptTotals({
        items: parsedItemsForTotals,
        discountCents,
        payments: effectivePayments.map((p) => ({
          method: p.method,
          amountCents: reaisToCents(p.amount),
        })),
        cashReceivedCents: reaisToCents(cashReceivedStr),
      }),
    [parsedItemsForTotals, discountCents, effectivePayments, cashReceivedStr],
  );

  const autoAmountInWords = useMemo(
    () => amountCentsToWordsPtBr(totals.totalCents),
    [totals.totalCents],
  );
  const amountInWords = customAmountWords ?? autoAmountInWords;

  // Rascunho automático em sessionStorage (somente quando não veio de prefill)
  useEffect(() => {
    if (prefill) return;
    let active = true;
    try {
      const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as Partial<{
        customerMode: "registered" | "walkin";
        selectedCustomer: ReceiptCustomerOption | null;
        walkinName: string;
        walkinDocument: string;
        walkinPhone: string;
        items: ReceiptDraftItem[];
        discountStr: string;
        warrantyDays: number;
        warrantyText: string;
        city: string;
        notes: string;
        showSignatures: boolean;
      }>;
      if (!saved || !Array.isArray(saved.items) || saved.items.length === 0) return;
      void Promise.resolve().then(() => {
        if (!active) return;
        if (saved.customerMode) setCustomerMode(saved.customerMode);
        if (saved.selectedCustomer) setSelectedCustomer(saved.selectedCustomer);
        if (saved.walkinName) setWalkinName(saved.walkinName);
        if (saved.walkinDocument) setWalkinDocument(saved.walkinDocument);
        if (saved.walkinPhone) setWalkinPhone(saved.walkinPhone);
        if (saved.items) setItems(saved.items);
        if (saved.discountStr !== undefined) setDiscountStr(saved.discountStr);
        if (typeof saved.warrantyDays === "number") setWarrantyDays(saved.warrantyDays);
        if (typeof saved.warrantyText === "string") setWarrantyText(saved.warrantyText);
        if (saved.city) setCity(saved.city);
        if (saved.notes !== undefined) setNotes(saved.notes);
        if (typeof saved.showSignatures === "boolean") setShowSignatures(saved.showSignatures);
      });
    } catch {
      // sessionStorage indisponível
    }
    return () => {
      active = false;
    };
  }, [prefill]);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          customerMode,
          selectedCustomer,
          walkinName,
          walkinDocument,
          walkinPhone,
          items,
          discountStr,
          warrantyDays,
          warrantyText,
          city,
          notes,
          showSignatures,
        }),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [
    customerMode,
    selectedCustomer,
    walkinName,
    walkinDocument,
    walkinPhone,
    items,
    discountStr,
    warrantyDays,
    warrantyText,
    city,
    notes,
    showSignatures,
  ]);

  function handleCustomerSearchChange(next: string) {
    setCustomerQuery(next);
    setCustomerOpen(true);
    if (customerSearchTimer.current) clearTimeout(customerSearchTimer.current);
    setSearchingCustomers(true);
    customerSearchTimer.current = setTimeout(async () => {
      try {
        const rows = await searchReceiptCustomersAction(next);
        setCustomerOptions(rows);
      } finally {
        setSearchingCustomers(false);
      }
    }, 180);
  }

  async function handleOpenEditCustomerDrawer() {
    if (!selectedCustomer) return;
    setLoadingDrawerEdit(true);
    try {
      const res = await loadCustomerForEditAction(selectedCustomer.id);
      if (res.error || !res.customer) {
        setServerError(res.error ?? "Não foi possível carregar os dados do cliente.");
        return;
      }
      setDrawerMode("edit");
      setDrawerCustomerId(res.customer.id);
      setDrawerInitial({
        type: res.customer.type,
        name: res.customer.name,
        legal_name: res.customer.legal_name,
        document: res.customer.document,
        phone: res.customer.phone,
        whatsapp: res.customer.whatsapp,
        email: res.customer.email,
        notes: res.customer.notes,
        address: {
          ...res.customer.address,
          state: res.customer.address.state as CustomerInput["address"] extends infer A
            ? A extends { state?: infer S }
              ? S
              : never
            : never,
        },
      });
      setDrawerOpen(true);
    } finally {
      setLoadingDrawerEdit(false);
    }
  }

  function handleOpenNewCustomerDrawer() {
    setDrawerMode("create");
    setDrawerCustomerId(undefined);
    setDrawerInitial(undefined);
    setDrawerOpen(true);
  }

  function updateItem(localId: string, patch: Partial<ReceiptDraftItem>) {
    setItems((prev) =>
      prev.map((item) => (item.localId === localId ? { ...item, ...patch } : item)),
    );
  }

  async function handleImeiInput(
    localId: string,
    field: "imei1" | "imei2",
    rawValue: string,
    nextFocusId?: string,
  ) {
    const digits = normalizeImei(rawValue);
    updateItem(localId, { [field]: digits });

    if (digits.length === 15) {
      if (validateImeiLuhn(digits)) {
        if (nextFocusId) {
          setTimeout(() => {
            document.getElementById(nextFocusId)?.focus();
          }, 0);
        }
        const matches = await checkImeiDuplicateAction(digits);
        setImeiDuplicates((prev) => ({ ...prev, [`${localId}:${field}`]: matches }));
      }
    } else {
      setImeiDuplicates((prev) => {
        if (!prev[`${localId}:${field}`]) return prev;
        const copy = { ...prev };
        delete copy[`${localId}:${field}`];
        return copy;
      });
    }
  }

  async function handleProductSearch(nextQuery: string) {
    setProductQuery(nextQuery);
    setSearchingProducts(true);
    try {
      const rows = await searchReceiptProductsAction(nextQuery);
      setProductOptions(rows);
    } finally {
      setSearchingProducts(false);
    }
  }

  function applyPrefill(p: ReceiptDraftPrefill) {
    setSourceMeta({ source_type: p.source_type, source_id: p.source_id });
    if (p.customer) {
      setCustomerMode("registered");
      setSelectedCustomer(p.customer);
    } else {
      setCustomerMode("walkin");
      setSelectedCustomer(null);
      setWalkinName(p.customer_name);
      setWalkinDocument(formatDocument(p.customer_document));
      setWalkinPhone(p.customer_phone);
    }
    setItems(
      p.items.length > 0
        ? p.items.map((item) => ({ ...item, localId: crypto.randomUUID() }))
        : [createEmptyItem("PHONE")],
    );
    setDiscountStr(p.discount > 0 ? formatMoneyInput(p.discount) : "");
    setWarrantyDays(p.warranty_days);
    setWarrantyText(p.warranty_text);
    setCity(p.city || "Maringá/PR");
    setShowSignatures(p.show_signatures);
    setNotes(p.notes);
    setCustomAmountWords(null);

    if (p.payments.length > 1) {
      setPaymentMode("MIXED");
      setMixedPayments(
        p.payments.map((pay) => ({
          localId: crypto.randomUUID(),
          method: pay.method,
          amountStr: formatMoneyInput(pay.amount),
          installments: pay.installments ?? 1,
        })),
      );
    } else if (p.payments.length === 1) {
      setPaymentMode("SINGLE");
      setSingleMethod(p.payments[0].method);
      setSingleInstallments(p.payments[0].installments ?? 1);
    }
  }

  function handleDuplicateLast() {
    setServerError(undefined);
    start(async () => {
      const res = await getLastReceiptForDuplicateAction();
      if (res.error || !res.prefill) {
        setServerError(res.error ?? "Não foi possível duplicar o último recibo.");
        return;
      }
      applyPrefill(res.prefill);
    });
  }

  const resolvedCustomer = useMemo(() => {
    if (customerMode === "registered" && selectedCustomer) {
      return {
        customer_id: selectedCustomer.id,
        customer_name: selectedCustomer.name,
        customer_document: selectedCustomer.document ?? null,
        customer_phone: selectedCustomer.whatsapp || selectedCustomer.phone || null,
        customer_address: selectedCustomer.addressSummary ?? null,
      };
    }
    return {
      customer_id: null,
      customer_name: walkinName.trim(),
      customer_document: walkinDocument.trim() || null,
      customer_phone: walkinPhone.trim() || null,
      customer_address: null,
    };
  }, [customerMode, selectedCustomer, walkinName, walkinDocument, walkinPhone]);

  const submitReceipt = useCallback(
    (andPrint: boolean) => {
      setServerError(undefined);
      start(async () => {
        const payload = {
          business_unit_id: businessUnitId,
          idempotency_key: idempotencyKey,
          customer_id: resolvedCustomer.customer_id,
          customer_name: resolvedCustomer.customer_name,
          customer_document: resolvedCustomer.customer_document,
          customer_phone: resolvedCustomer.customer_phone,
          customer_address: resolvedCustomer.customer_address,
          issued_on: issuedOn,
          city,
          discount: discountCents / 100,
          amount_in_words: amountInWords,
          warranty_days: warrantyDays,
          warranty_text: warrantyText,
          notes: notes.trim() || null,
          show_signatures: showSignatures,
          source_type: sourceMeta.source_type,
          source_id: sourceMeta.source_id,
          items: items.map((item) => {
            const desc =
              item.kind === "PHONE"
                ? buildReceiptItemDescription({
                    kind: item.kind,
                    description: item.description,
                    brand: item.brand,
                    model: item.model,
                    color: item.color,
                    ram: item.ram,
                    storage: item.storage,
                    quantity: item.quantity,
                    unit_price: reaisToCents(item.unit_price) / 100,
                  })
                : item.description.trim();
            return {
              kind: item.kind,
              description: desc,
              brand: item.brand.trim() || null,
              model: item.model.trim() || null,
              color: item.color.trim() || null,
              ram: item.ram.trim() || null,
              storage: item.storage.trim() || null,
              imei1: item.imei1.trim() || null,
              imei2: item.imei2.trim() || null,
              serial: item.serial.trim() || null,
              condition: item.condition,
              quantity: Number(item.quantity) || 1,
              unit_price: reaisToCents(item.unit_price) / 100,
              discount: reaisToCents(item.discount) / 100,
              product_id: item.product_id,
            };
          }),
          payments: effectivePayments.filter((p) => p.amount > 0),
        };

        const result = await createReceiptAction(payload);
        if (result.error || !result.id) {
          setServerError(result.error ?? "Não foi possível salvar o recibo.");
          return;
        }

        try {
          sessionStorage.removeItem(DRAFT_STORAGE_KEY);
        } catch {
          // ignore
        }

        if (andPrint) {
          router.push(`/recibos/${result.id}/imprimir?autoprint=1`);
        } else {
          router.push(`/recibos/${result.id}`);
        }
      });
    },
    [
      amountInWords,
      businessUnitId,
      city,
      discountCents,
      effectivePayments,
      idempotencyKey,
      issuedOn,
      items,
      notes,
      resolvedCustomer,
      router,
      showSignatures,
      sourceMeta,
      warrantyDays,
      warrantyText,
    ],
  );

  // Atalhos globais Ctrl+Enter (salvar) e Ctrl+P (salvar e imprimir)
  useEffect(() => {
    function onGlobalKeyDown(event: KeyboardEvent) {
      if (drawerOpen) return;
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        submitReceipt(false);
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "p") {
        event.preventDefault();
        submitReceipt(true);
      }
    }
    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, [drawerOpen, submitReceipt]);

  function handleFormKeyDown(event: React.KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter") return;
    if (event.ctrlKey || event.metaKey) return;
    const target = event.target as HTMLElement;
    if (target.dataset.receiptSearch === "true") return;
    if (target.tagName === "TEXTAREA" || target.tagName === "BUTTON") return;

    event.preventDefault();
    const form = formRef.current;
    if (!form) return;
    const focusables = Array.from(
      form.querySelectorAll<HTMLElement>(
        "input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])",
      ),
    );
    const index = focusables.indexOf(target);
    if (index >= 0 && index < focusables.length - 1) {
      focusables[index + 1]?.focus();
    }
  }

  const previewData = useMemo(
    () => ({
      customer_name: resolvedCustomer.customer_name || "NOME DO CLIENTE",
      customer_document: resolvedCustomer.customer_document,
      customer_phone: resolvedCustomer.customer_phone,
      customer_address: resolvedCustomer.customer_address,
      issued_on: issuedOn,
      city,
      discount: discountCents / 100,
      total: totals.totalCents / 100,
      amount_in_words: amountInWords,
      warranty_days: warrantyDays,
      warranty_text: warrantyText,
      notes: notes.trim() || null,
      show_signatures: showSignatures,
      issuer_snapshot: issuerSnapshot,
      items: items.map((item) => ({
        kind: item.kind,
        description: item.description || "ITEM",
        brand: item.brand,
        model: item.model,
        color: item.color,
        ram: item.ram,
        storage: item.storage,
        imei1: item.imei1,
        imei2: item.imei2,
        serial: item.serial,
        condition: item.condition,
        quantity: Number(item.quantity) || 1,
        unit_price: reaisToCents(item.unit_price) / 100,
        discount: reaisToCents(item.discount) / 100,
      })),
      payments: effectivePayments,
    }),
    [
      amountInWords,
      city,
      discountCents,
      effectivePayments,
      issuedOn,
      issuerSnapshot,
      items,
      notes,
      resolvedCustomer,
      showSignatures,
      totals.totalCents,
      warrantyDays,
      warrantyText,
    ],
  );

  return (
    <div className="space-y-4 pb-24">
      {/* Abas no mobile */}
      <div className="bg-card border-border grid grid-cols-2 gap-1 rounded-xl border p-1 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab("form")}
          className={`rounded-lg py-2 text-sm font-semibold transition ${
            mobileTab === "form" ? "bg-primary text-white" : "text-muted hover:text-foreground"
          }`}
        >
          Formulário
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("preview")}
          className={`rounded-lg py-2 text-sm font-semibold transition ${
            mobileTab === "preview" ? "bg-primary text-white" : "text-muted hover:text-foreground"
          }`}
        >
          Prévia A4
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.06fr)_minmax(0,0.94fr)] lg:items-start">
        {/* Esquerda: Formulário em 4 blocos */}
        <form
          ref={formRef}
          onSubmit={(e) => {
            e.preventDefault();
            submitReceipt(false);
          }}
          onKeyDown={handleFormKeyDown}
          className={`space-y-5 ${mobileTab === "preview" ? "hidden lg:block" : ""}`}
        >
          <datalist id={brandDatalistId}>
            {PHONE_BRANDS.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>

          {/* BLOCO 1 — Cliente */}
          <section className="bg-card border-border space-y-4 rounded-2xl border p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="bg-primary grid h-6 w-6 place-items-center rounded-full text-xs font-bold text-white">
                  1
                </span>
                <h2 className="text-foreground text-base font-bold">Cliente</h2>
              </div>

              <div className="bg-surface inline-flex rounded-lg border p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setCustomerMode("registered")}
                  className={`rounded-md px-2.5 py-1 transition ${
                    customerMode === "registered" ? "bg-primary text-white" : "text-muted"
                  }`}
                >
                  Cliente cadastrado
                </button>
                <button
                  type="button"
                  onClick={() => setCustomerMode("walkin")}
                  className={`rounded-md px-2.5 py-1 transition ${
                    customerMode === "walkin" ? "bg-primary text-white" : "text-muted"
                  }`}
                >
                  Consumidor sem cadastro
                </button>
              </div>
            </div>

            {customerMode === "registered" ? (
              <div className="space-y-3">
                {selectedCustomer ? (
                  <div className="border-border bg-surface flex items-start justify-between gap-3 rounded-xl border p-3.5">
                    <div className="min-w-0 space-y-0.5">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {selectedCustomer.name}
                      </p>
                      <p className="text-muted text-xs">
                        {[
                          selectedCustomer.document ? `CPF/CNPJ: ${selectedCustomer.document}` : "Sem documento",
                          selectedCustomer.city && selectedCustomer.state
                            ? `${selectedCustomer.city}/${selectedCustomer.state}`
                            : null,
                          selectedCustomer.whatsapp || selectedCustomer.phone,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      {!selectedCustomer.hasAddress && canUpdateCustomer && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-300">
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                          <span>Cliente sem endereço cadastrado.</span>
                          <button
                            type="button"
                            onClick={() => void handleOpenEditCustomerDrawer()}
                            disabled={loadingDrawerEdit}
                            className="font-semibold underline hover:text-amber-200"
                          >
                            {loadingDrawerEdit ? "Carregando…" : "Completar endereço"}
                          </button>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedCustomer(null)}
                      aria-label="Trocar cliente"
                      className="text-muted hover:text-foreground rounded-md p-1"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="text-muted pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" />
                      <Input
                        type="text"
                        data-receipt-search="true"
                        value={customerQuery}
                        onFocus={() => setCustomerOpen(true)}
                        onChange={(e) => handleCustomerSearchChange(e.target.value)}
                        placeholder="Buscar por nome, CPF/CNPJ ou telefone..."
                        className="pl-9 pr-8"
                      />
                      {searchingCustomers && (
                        <Loader2 className="text-muted absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 animate-spin" />
                      )}

                      {customerOpen && (
                        <div className="border-border bg-surface-elevated absolute z-30 mt-1.5 max-h-64 w-full overflow-y-auto rounded-xl border p-1 shadow-xl">
                          {customerOptions.length === 0 ? (
                            <p className="text-muted px-3 py-3 text-xs">
                              Nenhum cliente encontrado.
                            </p>
                          ) : (
                            customerOptions.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => {
                                  setSelectedCustomer(c);
                                  setCustomerOpen(false);
                                  setCustomerQuery("");
                                }}
                                className="hover:bg-surface flex w-full flex-col rounded-lg px-3 py-2 text-left transition"
                              >
                                <span className="text-sm font-medium text-foreground">{c.name}</span>
                                <span className="text-muted text-xs">
                                  {[
                                    c.document ? `CPF/CNPJ: ${c.document}` : "Sem documento",
                                    c.city && c.state ? `${c.city}/${c.state}` : "Sem cidade",
                                    c.whatsapp || c.phone,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>

                    {canCreateCustomer && (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={handleOpenNewCustomerDrawer}
                        className="shrink-0"
                      >
                        <UserPlus className="h-4 w-4" />
                        Novo cliente
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold sm:col-span-2">
                  Nome completo do consumidor
                  <Input
                    className="mt-1.5"
                    value={walkinName}
                    onChange={(e) => setWalkinName(e.target.value)}
                    placeholder="Nome do comprador"
                  />
                </label>
                <label className="text-xs font-semibold">
                  CPF / CNPJ (opcional)
                  <Input
                    className="mt-1.5"
                    inputMode="numeric"
                    value={walkinDocument}
                    onChange={(e) => setWalkinDocument(formatDocument(e.target.value))}
                    placeholder="000.000.000-00"
                  />
                </label>
                <label className="text-xs font-semibold">
                  Telefone / WhatsApp (opcional)
                  <Input
                    className="mt-1.5"
                    type="tel"
                    value={walkinPhone}
                    onChange={(e) => setWalkinPhone(e.target.value)}
                    placeholder="(44) 99999-9999"
                  />
                </label>
              </div>
            )}
          </section>

          {/* BLOCO 2 — Itens */}
          <section className="bg-card border-border space-y-4 rounded-2xl border p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="bg-primary grid h-6 w-6 place-items-center rounded-full text-xs font-bold text-white">
                  2
                </span>
                <h2 className="text-foreground text-base font-bold">Itens</h2>
              </div>
              <span className="text-muted text-xs">{items.length} / 30</span>
            </div>

            <div className="space-y-4">
              {items.map((item, idx) => {
                const imei1Valid = !item.imei1 || validateImeiLuhn(item.imei1);
                const imei2Valid = !item.imei2 || validateImeiLuhn(item.imei2);
                const dup1 = imeiDuplicates[`${item.localId}:imei1`] ?? [];
                const dup2 = imeiDuplicates[`${item.localId}:imei2`] ?? [];
                const itemTotalCents = calculateItemTotalCents({
                  quantity: Number(item.quantity) || 0,
                  unitPriceCents: reaisToCents(item.unit_price),
                  discountCents: reaisToCents(item.discount),
                });

                return (
                  <div
                    key={item.localId}
                    draggable={items.length > 1}
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIndex === null || dragIndex === idx) return;
                      setItems((prev) => {
                        const next = [...prev];
                        const [moved] = next.splice(dragIndex, 1);
                        if (moved) next.splice(idx, 0, moved);
                        return next;
                      });
                      setDragIndex(null);
                    }}
                    className="border-border bg-surface/60 space-y-3 rounded-xl border p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {items.length > 1 && (
                          <GripVertical className="text-muted h-4 w-4 cursor-grab" aria-hidden="true" />
                        )}
                        <span className="text-xs font-bold uppercase text-foreground">
                          Item #{idx + 1}
                        </span>
                        <span className="text-primary text-xs font-bold tabular-nums">
                          {formatCentsBrl(itemTotalCents)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {items.length > 1 && (
                          <>
                            <button
                              type="button"
                              aria-label="Mover item para cima"
                              disabled={idx === 0}
                              onClick={() =>
                                setItems((prev) => {
                                  const next = [...prev];
                                  [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                                  return next;
                                })
                              }
                              className="border-border rounded border p-1 text-muted hover:text-foreground disabled:opacity-30"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Mover item para baixo"
                              disabled={idx === items.length - 1}
                              onClick={() =>
                                setItems((prev) => {
                                  const next = [...prev];
                                  [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                                  return next;
                                })
                              }
                              className="border-border rounded border p-1 text-muted hover:text-foreground disabled:opacity-30"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setProductPickerIndex(productPickerIndex === idx ? null : idx);
                            if (productPickerIndex !== idx) {
                              void handleProductSearch("");
                            }
                          }}
                          className="border-border hover:border-primary/50 inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium text-muted hover:text-foreground"
                        >
                          <PackageSearch className="h-3.5 w-3.5" />
                          Vincular produto
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setItems((prev) => [
                              ...prev,
                              { ...item, localId: crypto.randomUUID(), imei1: "", imei2: "", serial: "" },
                            ])
                          }
                          disabled={items.length >= 30}
                          className="border-border hover:border-primary/50 inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium text-muted hover:text-foreground"
                        >
                          <Copy className="h-3 w-3" />
                          Duplicar
                        </button>
                        {items.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setItems((prev) => prev.filter((candidate) => candidate.localId !== item.localId))
                            }
                            aria-label="Remover item"
                            className="rounded-md border border-red-500/30 p-1 text-red-400 hover:bg-red-500/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Vínculo opcional com catálogo (sem baixar estoque) */}
                    {productPickerIndex === idx && (
                      <div className="border-border bg-card space-y-2 rounded-lg border p-3">
                        <div className="flex items-center gap-2">
                          <Input
                            type="text"
                            data-receipt-search="true"
                            value={productQuery}
                            onChange={(e) => void handleProductSearch(e.target.value)}
                            placeholder="Buscar produto do catálogo (apenas preenche descrição e preço)..."
                            className="h-8 text-xs"
                          />
                          {searchingProducts && <Loader2 className="h-4 w-4 animate-spin text-muted" />}
                        </div>
                        <div className="max-h-36 space-y-1 overflow-y-auto">
                          {productOptions.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                updateItem(item.localId, {
                                  product_id: p.id,
                                  description: p.name,
                                  model: item.kind === "PHONE" && !item.model ? p.name : item.model,
                                  unit_price: formatMoneyInput(p.sale_price),
                                });
                                setProductPickerIndex(null);
                              }}
                              className="hover:bg-surface flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs"
                            >
                              <span className="truncate font-medium">
                                {p.sku} · {p.name}
                              </span>
                              <span className="shrink-0 font-semibold tabular-nums">
                                {formatCentsBrl(reaisToCents(p.sale_price))}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Chips de tipo */}
                    <div className="flex flex-wrap gap-1.5">
                      {RECEIPT_ITEM_KINDS.map((kind) => (
                        <button
                          key={kind}
                          type="button"
                          onClick={() => updateItem(item.localId, { kind })}
                          className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                            item.kind === kind
                              ? "border-primary bg-primary text-white"
                              : "border-border bg-card text-muted hover:text-foreground"
                          }`}
                        >
                          {RECEIPT_KIND_LABELS[kind]}
                        </button>
                      ))}
                    </div>

                    {item.kind === "PHONE" ? (
                      <div className="space-y-3">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="text-xs font-semibold">
                            Marca
                            <Input
                              className="mt-1"
                              list={brandDatalistId}
                              value={item.brand}
                              onChange={(e) => updateItem(item.localId, { brand: e.target.value })}
                              placeholder="Ex.: Xiaomi, Samsung, Apple"
                            />
                          </label>
                          <label className="text-xs font-semibold">
                            Modelo
                            <Input
                              className="mt-1"
                              value={item.model}
                              onChange={(e) => updateItem(item.localId, { model: e.target.value })}
                              placeholder="Ex.: Note 11, iPhone 13"
                            />
                          </label>
                        </div>

                        {/* Chips rápidos de memória */}
                        <div className="space-y-1.5">
                          <span className="text-xs font-semibold">Memória / Armazenamento</span>
                          <div className="flex flex-wrap gap-1.5">
                            {MEMORY_CHIPS.map((chip) => {
                              const active =
                                item.storage === chip.storage && item.ram === chip.ram;
                              return (
                                <button
                                  key={chip.label}
                                  type="button"
                                  onClick={() =>
                                    updateItem(item.localId, {
                                      storage: chip.storage,
                                      ram: chip.ram,
                                    })
                                  }
                                  className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition ${
                                    active
                                      ? "border-primary bg-primary/15 text-primary"
                                      : "border-border bg-card text-muted hover:text-foreground"
                                  }`}
                                >
                                  {chip.label}
                                </button>
                              );
                            })}
                          </div>
                          <div className="grid grid-cols-2 gap-3 pt-1">
                            <Input
                              value={item.storage}
                              onChange={(e) => updateItem(item.localId, { storage: e.target.value })}
                              placeholder="Armazenamento (ex.: 128GB)"
                            />
                            <Input
                              value={item.ram}
                              onChange={(e) => updateItem(item.localId, { ram: e.target.value })}
                              placeholder="RAM (ex.: 4GB)"
                            />
                          </div>
                        </div>

                        {/* Chips rápidos de cor e condição */}
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="space-y-1.5">
                            <span className="text-xs font-semibold">Cor</span>
                            <div className="flex flex-wrap gap-1">
                              {COLOR_CHIPS.map((color) => (
                                <button
                                  key={color}
                                  type="button"
                                  onClick={() => updateItem(item.localId, { color })}
                                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                                    item.color.toLowerCase() === color.toLowerCase()
                                      ? "border-primary bg-primary/15 text-primary"
                                      : "border-border bg-card text-muted hover:text-foreground"
                                  }`}
                                >
                                  {color}
                                </button>
                              ))}
                            </div>
                            <Input
                              value={item.color}
                              onChange={(e) => updateItem(item.localId, { color: e.target.value })}
                              placeholder="Cor do aparelho"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <span className="text-xs font-semibold">Condição</span>
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              {RECEIPT_CONDITIONS.map((cond) => (
                                <button
                                  key={cond}
                                  type="button"
                                  onClick={() => updateItem(item.localId, { condition: cond })}
                                  className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                                    item.condition === cond
                                      ? "border-primary bg-primary/15 text-primary"
                                      : "border-border bg-card text-muted hover:text-foreground"
                                  }`}
                                >
                                  {RECEIPT_CONDITION_LABELS[cond]}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* IMEI 1 e IMEI 2 */}
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <label className="text-xs font-semibold">
                              IMEI 1 (leitor de código de barras ou manual)
                              <Input
                                id={`imei1-${item.localId}`}
                                className="mt-1 font-mono"
                                inputMode="numeric"
                                maxLength={15}
                                value={item.imei1}
                                onChange={(e) =>
                                  void handleImeiInput(
                                    item.localId,
                                    "imei1",
                                    e.target.value,
                                    `imei2-${item.localId}`,
                                  )
                                }
                                placeholder="15 dígitos"
                              />
                            </label>
                            {item.imei1 && !imei1Valid && (
                              <p className="mt-1 text-xs text-red-400">
                                IMEI inválido (verifique os 15 dígitos / Luhn).
                              </p>
                            )}
                            {dup1.length > 0 && (
                              <p className="mt-1 flex items-center gap-1 rounded bg-amber-500/15 px-2 py-1 text-[11px] text-amber-300">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                Já emitido em {dup1.map((d) => `${d.number} (${d.customer_masked})`).join(", ")}
                              </p>
                            )}
                          </div>

                          <div>
                            <label className="text-xs font-semibold">
                              IMEI 2 (opcional)
                              <Input
                                id={`imei2-${item.localId}`}
                                className="mt-1 font-mono"
                                inputMode="numeric"
                                maxLength={15}
                                value={item.imei2}
                                onChange={(e) =>
                                  void handleImeiInput(
                                    item.localId,
                                    "imei2",
                                    e.target.value,
                                    `price-${item.localId}`,
                                  )
                                }
                                placeholder="15 dígitos"
                              />
                            </label>
                            {item.imei2 && !imei2Valid && (
                              <p className="mt-1 text-xs text-red-400">
                                IMEI 2 inválido (verifique os 15 dígitos / Luhn).
                              </p>
                            )}
                            {dup2.length > 0 && (
                              <p className="mt-1 flex items-center gap-1 rounded bg-amber-500/15 px-2 py-1 text-[11px] text-amber-300">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                Já emitido em {dup2.map((d) => `${d.number} (${d.customer_masked})`).join(", ")}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="text-xs font-semibold sm:col-span-2">
                          Descrição
                          <Input
                            className="mt-1"
                            value={item.description}
                            onChange={(e) =>
                              updateItem(item.localId, { description: e.target.value })
                            }
                            placeholder="Descrição do produto, peça ou serviço"
                          />
                        </label>
                        <label className="text-xs font-semibold sm:col-span-2">
                          Nº de série / referência (opcional)
                          <Input
                            className="mt-1"
                            value={item.serial}
                            onChange={(e) => updateItem(item.localId, { serial: e.target.value })}
                            placeholder="Opcional"
                          />
                        </label>
                      </div>
                    )}

                    {/* Quantidade, valor unitário, desconto do item */}
                    <div className="grid gap-3 sm:grid-cols-3">
                      <label className="text-xs font-semibold">
                        Quantidade
                        <Input
                          className="mt-1"
                          type="number"
                          min={0.001}
                          step="any"
                          value={item.quantity}
                          onChange={(e) =>
                            updateItem(item.localId, {
                              quantity: Math.max(0.001, Number(e.target.value) || 1),
                            })
                          }
                        />
                      </label>
                      <label className="text-xs font-semibold">
                        Valor unitário (R$)
                        <Input
                          id={`price-${item.localId}`}
                          className="mt-1"
                          inputMode="decimal"
                          value={item.unit_price}
                          onChange={(e) =>
                            updateItem(item.localId, { unit_price: e.target.value })
                          }
                          placeholder="0,00"
                        />
                      </label>
                      <label className="text-xs font-semibold">
                        Desconto do item (R$)
                        <Input
                          className="mt-1"
                          inputMode="decimal"
                          value={item.discount}
                          onChange={(e) =>
                            updateItem(item.localId, { discount: e.target.value })
                          }
                          placeholder="0,00"
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>

            <Button
              type="button"
              variant="secondary"
              disabled={items.length >= 30}
              onClick={() => setItems((prev) => [...prev, createEmptyItem("ACCESSORY")])}
              className="w-full"
            >
              <Plus className="h-4 w-4" />
              Adicionar outro item
            </Button>
          </section>

          {/* BLOCO 3 — Pagamento */}
          <section className="bg-card border-border space-y-4 rounded-2xl border p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="bg-primary grid h-6 w-6 place-items-center rounded-full text-xs font-bold text-white">
                  3
                </span>
                <h2 className="text-foreground text-base font-bold">Pagamento</h2>
              </div>
              <span className="text-lg font-black tabular-nums text-foreground">
                {formatCentsBrl(totals.totalCents)}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold">
                Desconto geral (R$)
                <Input
                  className="mt-1"
                  inputMode="decimal"
                  value={discountStr}
                  onChange={(e) => setDiscountStr(e.target.value)}
                  placeholder="0,00"
                />
              </label>
              <div className="flex flex-col justify-end text-xs">
                <span className="text-muted">Subtotal dos itens:</span>
                <span className="text-sm font-semibold tabular-nums">
                  {formatCentsBrl(totals.subtotalCents)}
                </span>
              </div>
            </div>

            {/* Chips de forma de pagamento */}
            <div className="flex flex-wrap gap-1.5">
              {RECEIPT_PAYMENT_METHODS.map((method) => {
                const active = paymentMode === "SINGLE" && singleMethod === method;
                return (
                  <button
                    key={method}
                    type="button"
                    onClick={() => {
                      setPaymentMode("SINGLE");
                      setSingleMethod(method);
                    }}
                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? "border-primary bg-primary text-white"
                        : "border-border bg-surface text-muted hover:text-foreground"
                    }`}
                  >
                    {RECEIPT_PAYMENT_LABELS[method]}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setPaymentMode("MIXED")}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                  paymentMode === "MIXED"
                    ? "border-primary bg-primary text-white"
                    : "border-border bg-surface text-muted hover:text-foreground"
                }`}
              >
                Misto
              </button>
            </div>

            {paymentMode === "SINGLE" && singleMethod === "CREDIT_CARD" && (
              <label className="block max-w-44 text-xs font-semibold">
                Parcelas
                <select
                  value={singleInstallments}
                  onChange={(e) => setSingleInstallments(Number(e.target.value) || 1)}
                  className="mt-1 h-10 w-full rounded-lg border px-3 text-sm"
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n}x
                    </option>
                  ))}
                </select>
              </label>
            )}

            {paymentMode === "SINGLE" && singleMethod === "CASH" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold">
                  Valor recebido em dinheiro (R$)
                  <Input
                    className="mt-1"
                    inputMode="decimal"
                    value={cashReceivedStr}
                    onChange={(e) => setCashReceivedStr(e.target.value)}
                    placeholder="0,00"
                  />
                </label>
                <div className="border-border bg-surface flex flex-col justify-center rounded-xl border px-3.5 py-2">
                  <span className="text-muted text-xs">Troco</span>
                  <span className="text-base font-bold text-emerald-400 tabular-nums">
                    {formatCentsBrl(totals.changeCents)}
                  </span>
                </div>
              </div>
            )}

            {paymentMode === "MIXED" && (
              <div className="space-y-2.5">
                {mixedPayments.map((pay, idx) => (
                  <div key={pay.localId} className="grid items-end gap-2 sm:grid-cols-[1fr_130px_90px_auto]">
                    <label className="text-xs font-semibold">
                      Forma #{idx + 1}
                      <select
                        value={pay.method}
                        onChange={(e) => {
                          const m = e.target.value as ReceiptPaymentMethod;
                          setMixedPayments((prev) =>
                            prev.map((row) => (row.localId === pay.localId ? { ...row, method: m } : row)),
                          );
                        }}
                        className="mt-1 h-10 w-full rounded-lg border px-3 text-sm"
                      >
                        {RECEIPT_PAYMENT_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {RECEIPT_PAYMENT_LABELS[m]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs font-semibold">
                      Valor (R$)
                      <Input
                        className="mt-1"
                        inputMode="decimal"
                        value={pay.amountStr}
                        onChange={(e) =>
                          setMixedPayments((prev) =>
                            prev.map((row) =>
                              row.localId === pay.localId ? { ...row, amountStr: e.target.value } : row,
                            ),
                          )
                        }
                        placeholder="0,00"
                      />
                    </label>
                    {pay.method === "CREDIT_CARD" ? (
                      <label className="text-xs font-semibold">
                        Parcelas
                        <select
                          value={pay.installments}
                          onChange={(e) => {
                            const inst = Number(e.target.value) || 1;
                            setMixedPayments((prev) =>
                              prev.map((row) =>
                                row.localId === pay.localId ? { ...row, installments: inst } : row,
                              ),
                            );
                          }}
                          className="mt-1 h-10 w-full rounded-lg border px-2 text-sm"
                        >
                          {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                            <option key={n} value={n}>
                              {n}x
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <div />
                    )}
                    {mixedPayments.length > 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          setMixedPayments((prev) => prev.filter((row) => row.localId !== pay.localId))
                        }
                        aria-label="Remover forma"
                        className="mb-1 rounded-lg border border-red-500/30 p-2 text-red-400 hover:bg-red-500/10"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={mixedPayments.length >= 10}
                    onClick={() =>
                      setMixedPayments((prev) => [
                        ...prev,
                        { localId: crypto.randomUUID(), method: "PIX", amountStr: "", installments: 1 },
                      ])
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Adicionar pagamento
                  </Button>
                  <span
                    className={`text-xs font-semibold tabular-nums ${
                      totals.remainingCents === 0 ? "text-emerald-400" : "text-amber-400"
                    }`}
                  >
                    {totals.remainingCents === 0
                      ? "Pagamentos conferem com o total"
                      : `Diferença: ${formatCentsBrl(totals.remainingCents)}`}
                  </span>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="receipt-amount-words" className="text-xs font-semibold">
                  Valor por extenso
                </label>
                {customAmountWords !== null && (
                  <button
                    type="button"
                    onClick={() => setCustomAmountWords(null)}
                    className="text-primary inline-flex items-center gap-1 text-xs font-medium hover:underline"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Recalcular automático
                  </button>
                )}
              </div>
              <Input
                id="receipt-amount-words"
                value={amountInWords}
                onChange={(e) => setCustomAmountWords(e.target.value)}
              />
            </div>
          </section>

          {/* BLOCO 4 — Garantia e fechamento */}
          <section className="bg-card border-border space-y-4 rounded-2xl border p-5">
            <div className="flex items-center gap-2.5">
              <span className="bg-primary grid h-6 w-6 place-items-center rounded-full text-xs font-bold text-white">
                4
              </span>
              <h2 className="text-foreground text-base font-bold">Garantia e fechamento</h2>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {WARRANTY_CHIPS.map((chip) => (
                <button
                  key={chip.days}
                  type="button"
                  onClick={() => {
                    setWarrantyDays(chip.days);
                    setWarrantyText(buildDefaultWarrantyText(chip.days));
                  }}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    warrantyDays === chip.days
                      ? "border-primary bg-primary text-white"
                      : "border-border bg-surface text-muted hover:text-foreground"
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <label className="block text-xs font-semibold">
              Texto do termo de garantia
              <textarea
                value={warrantyText}
                onChange={(e) => setWarrantyText(e.target.value)}
                rows={4}
                className="mt-1.5 w-full rounded-lg border p-3 text-xs leading-relaxed outline-none focus:border-primary"
                placeholder="Deixe em branco para omitir o termo de garantia"
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold">
                Data de emissão
                <Input
                  className="mt-1"
                  type="date"
                  value={issuedOn}
                  onChange={(e) => setIssuedOn(e.target.value)}
                />
              </label>
              <label className="text-xs font-semibold">
                Cidade / UF
                <Input
                  className="mt-1"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Maringá/PR"
                />
              </label>
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={showSignatures}
                onChange={(e) => setShowSignatures(e.target.checked)}
                className="accent-primary h-4 w-4 rounded"
              />
              <span>Exibir linhas de assinatura (Loja e Cliente)</span>
            </label>

            <label className="block text-xs font-semibold">
              Observações (opcional)
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                className="mt-1.5 w-full rounded-lg border p-3 text-xs outline-none focus:border-primary"
                placeholder="Anotações adicionais do recibo..."
              />
            </label>
          </section>

          {serverError && (
            <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3.5 text-sm text-red-300">
              {serverError}
            </div>
          )}
        </form>

        {/* Direita: Pré-visualização A4 ao vivo */}
        <aside className={`${mobileTab === "form" ? "hidden lg:block" : ""} lg:sticky lg:top-20`}>
          <div className="mb-2 flex items-center justify-between text-xs text-muted">
            <span className="font-semibold tracking-wide uppercase">Pré-visualização A4 ao vivo</span>
            <span>Enter avança · Ctrl+Enter salva · Ctrl+P imprime</span>
          </div>
          <div className="border-border overflow-auto rounded-2xl border bg-slate-200 p-3">
            <div className="origin-top-left lg:scale-[0.58] lg:w-[210mm]" style={{ height: "auto" }}>
              <ReceiptSheet receipt={previewData} format="A4" preview />
            </div>
          </div>
        </aside>
      </div>

      {/* Barra inferior fixa */}
      <div className="bg-card/95 border-border fixed inset-x-0 bottom-0 z-30 border-t px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-muted block text-[11px] uppercase">Total do recibo</span>
            <strong className="text-foreground text-xl font-black tabular-nums">
              {formatCentsBrl(totals.totalCents)}
            </strong>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={handleDuplicateLast}
            >
              <Copy className="h-4 w-4" />
              Duplicar último
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => submitReceipt(false)}
            >
              <Save className="h-4 w-4" />
              {pending ? "Salvando…" : "Salvar"}
            </Button>
            <Button
              type="button"
              disabled={pending}
              onClick={() => submitReceipt(true)}
            >
              <Printer className="h-4 w-4" />
              {pending ? "Emitindo…" : "Salvar e imprimir"}
            </Button>
          </div>
        </div>
      </div>

      {/* Gaveta rápida de cliente (reutiliza CustomerForm do 19) */}
      <CustomerQuickDrawer
        open={drawerOpen}
        mode={drawerMode}
        customerId={drawerCustomerId}
        initial={drawerInitial}
        onClose={() => setDrawerOpen(false)}
        onSaved={(saved) => {
          if (!saved.id || !saved.name) return;
          const option: ReceiptCustomerOption = {
            id: saved.id,
            name: saved.name,
            document: saved.document ?? null,
            phone: saved.phone ?? null,
            whatsapp: saved.whatsapp ?? null,
            city: saved.city ?? null,
            state: saved.state ?? null,
            addressSummary:
              saved.city && saved.state ? `${saved.city}/${saved.state}` : null,
            hasAddress: Boolean(saved.hasAddress),
          };
          setCustomerMode("registered");
          setSelectedCustomer(option);
          setCustomerOptions((prev) => [
            option,
            ...prev.filter((c) => c.id !== option.id),
          ]);
        }}
      />
    </div>
  );
}

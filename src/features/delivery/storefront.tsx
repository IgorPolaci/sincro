"use client";

import {
  type FormEvent,
  type RefObject,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { createPublicOrder, quotePublicOrder, recordCheckoutAttemptAction, type PublicOrderQuote } from "./actions";
import {
  addItemToStorefrontCart,
  buildStorefrontCartId,
  getStorefrontCartCapacity,
  getStorefrontLineCapacity,
  type StorefrontCartItem,
  type StorefrontOptionGroup,
  type StorefrontProduct,
} from "./storefront-cart";
import { computeVariablePricing, formatVariationAvailability, type CatalogVariation } from "@/lib/variations";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/utils";
import { publicOrderDeliverySchema } from "@/lib/validations/delivery";
import styles from "./storefront.module.css";

type Store = {
  name: string;
  slug: string;
  description: string | null;
  is_open: boolean;
  minimum_order: number | string;
  delivery_enabled: boolean;
  pickup_enabled: boolean;
  local_enabled: boolean;
  whatsapp: string | null;
  opening_hours: string | null;
  accent_color: string;
  logo_path: string | null;
  banner_path: string | null;
  store_description?: string | null;
  instagram_handle?: string | null;
  whatsapp_contact?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
};

type StoreStatus = {
  is_open: boolean;
  message: string;
  next_opening?: string | null;
  closes_at?: string | null;
  store_description?: string | null;
  instagram_handle?: string | null;
  whatsapp_contact?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
};

type Suggestion = { source_product_id: string; suggested_product_id: string };
type OptionGroup = StorefrontOptionGroup;
type Product = StorefrontProduct;
type Category = { id: string; name: string; description?: string | null };
type Zone = { id: string; name: string; neighborhood: string; fee: number | string; minimum_order: number | string };
type CartItem = StorefrontCartItem;
type CheckoutStep = "catalog" | "cart" | "payment";

const desktopQuery = "(min-width: 1024px)";
function subscribeToLayout(onChange: () => void) {
  const media = window.matchMedia(desktopQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function createCheckoutRequestId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return [hex.slice(0, 4), hex.slice(4, 6), hex.slice(6, 8), hex.slice(8, 10), hex.slice(10)]
    .map((part) => part.join(""))
    .join("-");
}

function keepFocusInPanel(event: KeyboardEvent, panel: HTMLElement, close: () => void) {
  if (event.key === "Escape") {
    event.preventDefault();
    close();
  }
  if (event.key !== "Tab") return;

  const focusable = Array.from(
    panel.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex="0"]'),
  ).filter((element) => element.tabIndex >= 0 && !element.matches(":disabled") && element.getClientRects().length > 0);
  const first = focusable[0];
  const last = focusable.at(-1);
  const active = document.activeElement;
  const startsOutside = !focusable.some((element) => element === active);
  if (event.shiftKey && (active === first || startsOutside)) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && (active === last || startsOutside)) {
    event.preventDefault();
    first?.focus();
  }
}

function quoteTotalsMatch(
  a: { subtotal: number; delivery_fee: number; discount: number; total: number },
  b: PublicOrderQuote,
) {
  return (["subtotal", "delivery_fee", "discount", "total"] as const).every(
    (field) => Math.round(a[field] * 100) === Math.round(b[field] * 100),
  );
}

export function Storefront({
  store,
  products,
  categories,
  zones,
  status,
  suggestions,
}: {
  store: Store;
  products: Product[];
  categories: Category[];
  zones: Zone[];
  status: StoreStatus;
  suggestions: Suggestion[];
}) {
  const supabase = useMemo(() => createClient(), []);
  const assetUrl = (path: string) =>
    path.startsWith("/") ? path : supabase.storage.from("storefront-assets").getPublicUrl(path).data.publicUrl;

  const [sessionToken] = useState(() =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `sess_${Date.now()}_${Math.random().toString(36).slice(2)}`,
  );

  const [cart, setCart] = useState<CartItem[]>([]);
  const [order, setOrder] = useState<{ number: string; public_code: string; total: number }>();
  const desktop = useSyncExternalStore(
    subscribeToLayout,
    () => window.matchMedia(desktopQuery).matches,
    () => false,
  );
  const [step, setStep] = useState<CheckoutStep>("catalog");
  const mobileCheckout = !desktop && !order && step !== "catalog";
  const checkoutRef = useRef<HTMLFormElement>(null);
  const customizerRef = useRef<HTMLDivElement>(null);
  const checkoutHeading = useRef<HTMLHeadingElement>(null);
  const panelBody = useRef<HTMLFieldSetElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const mobileBag = useRef<HTMLButtonElement>(null);
  const checkoutTrigger = useRef<HTMLElement | null>(null);
  const customizerTrigger = useRef<HTMLElement | null>(null);
  const [pending, startTransition] = useTransition();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState<string>();
  const [customizing, setCustomizing] = useState<Product | null>(null);
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState("all");
  const [fulfillment, setFulfillment] = useState<"DELIVERY" | "PICKUP" | "LOCAL">(
    store.pickup_enabled ? "PICKUP" : store.delivery_enabled ? "DELIVERY" : "LOCAL",
  );
  const [zoneId, setZoneId] = useState("");

  // Form states with persistent labels
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"PIX" | "CASH" | "CREDIT_CARD" | "DEBIT_CARD">("PIX");
  const [cashChangeFor, setCashChangeFor] = useState("");
  const [street, setStreet] = useState("");
  const [number, setNumber] = useState("");
  const [complement, setComplement] = useState("");
  const [notes, setNotes] = useState("");

  // Coupon state
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState("");

  const quoteInput = useMemo(
    () => ({
      slug: store.slug,
      fulfillment,
      deliveryZoneId: fulfillment === "DELIVERY" ? zoneId || null : null,
      couponCode: appliedCoupon || undefined,
      items: cart.map((item) => ({
        product_id: item.id,
        variation_id: item.variationId,
        quantity: item.quantity,
        option_ids: item.optionIds,
      })),
    }),
    [cart, fulfillment, zoneId, appliedCoupon, store.slug],
  );
  const [quoteResult, setQuoteResult] = useState<{
    input: typeof quoteInput;
    quote?: PublicOrderQuote;
    error?: string;
  }>();
  const quoteRevision = useRef(0);

  // Price / quote change alert for reconfirmation
  const [priceChangeConfirmation, setPriceChangeConfirmation] = useState<{
    input: typeof quoteInput;
    newQuote: PublicOrderQuote;
    message: string;
  } | null>(null);

  const clientRequestIdRef = useRef<string | undefined>(undefined);

  const checkoutAttemptRecorded = useRef(false);
  const hadCouponAttemptRef = useRef(false);

  const panelOpen = mobileCheckout || Boolean(customizing);
  useLayoutEffect(() => {
    if (!panelOpen) return;
    const body = document.body;
    const original = body.style.cssText;
    const scrollY = window.scrollY;
    const scrollX = window.scrollX;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    const padding = Number.parseFloat(getComputedStyle(body).paddingRight) || 0;
    Object.assign(body.style, {
      position: "fixed",
      top: `${-scrollY}px`,
      left: "0",
      right: "0",
      paddingRight: `${padding + scrollbar}px`,
    });
    return () => {
      body.style.cssText = original;
      window.scrollTo({ top: scrollY, left: scrollX, behavior: "instant" });
    };
  }, [panelOpen]);

  useLayoutEffect(() => {
    if (!mobileCheckout) return;
    const panel = checkoutRef.current;
    const viewport = window.visualViewport;
    if (!panel || !viewport) return;
    const fitViewport = () => {
      panel.style.setProperty("--store-viewport-height", `${viewport.height}px`);
      panel.style.setProperty("--store-viewport-top", `${viewport.offsetTop}px`);
      const active = document.activeElement;
      if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
        if (panelBody.current?.contains(active)) active.scrollIntoView({ block: "nearest" });
      }
    };
    fitViewport();
    viewport.addEventListener("resize", fitViewport);
    viewport.addEventListener("scroll", fitViewport);
    return () => {
      viewport.removeEventListener("resize", fitViewport);
      viewport.removeEventListener("scroll", fitViewport);
      panel.style.removeProperty("--store-viewport-height");
      panel.style.removeProperty("--store-viewport-top");
    };
  }, [mobileCheckout]);

  useLayoutEffect(() => {
    if (mobileCheckout) {
      if (panelBody.current) panelBody.current.scrollTop = 0;
      checkoutHeading.current?.focus({ preventScroll: true });
    }
  }, [mobileCheckout, step]);

  // Trigger checkout initiation metric
  useEffect(() => {
    if (cart.length > 0 && !checkoutAttemptRecorded.current) {
      checkoutAttemptRecorded.current = true;
      recordCheckoutAttemptAction({
        slug: store.slug,
        sessionToken,
        hadCouponAttempt: hadCouponAttemptRef.current,
        couponCode: appliedCoupon || null,
      }).catch(() => {});
    }
  }, [cart.length, store.slug, sessionToken, appliedCoupon]);

  // Request dynamic server quote whenever cart, fulfillment, zone, or applied coupon changes
  useEffect(() => {
    if (quoteInput.items.length === 0) return;
    let cancelled = false;
    const revision = quoteRevision.current;
    const timer = setTimeout(async () => {
      if (revision !== quoteRevision.current) return;
      const response = await quotePublicOrder(quoteInput).catch(() => ({
        error: "Não foi possível calcular o pedido. Tente novamente.",
      }));
      if (!cancelled && revision === quoteRevision.current) setQuoteResult({ input: quoteInput, ...response });
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [quoteInput]);

  const visible = products.filter(
    (product) =>
      (categoryId === "all" || product.category_id === categoryId) &&
      product.name.toLocaleLowerCase("pt-BR").includes(query.toLocaleLowerCase("pt-BR")) &&
      (fulfillment !== "DELIVERY" || (product.available_for_delivery ?? product.delivery ?? true)) &&
      (fulfillment !== "PICKUP" || (product.available_for_pickup ?? product.pickup ?? true)),
  );

  const localSubtotal = useMemo(() => cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0), [cart]);
  const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const zone = zones.find((item) => item.id === zoneId);
  const localFee = fulfillment === "DELIVERY" ? Number(zone?.fee ?? 0) : 0;

  // Use server quote if available and cart has items, otherwise local calculation
  const activeQuoteResult = quoteResult?.input === quoteInput ? quoteResult : null;
  const activeServerQuote = activeQuoteResult?.quote;
  const activeConfirmation = priceChangeConfirmation?.input === quoteInput ? priceChangeConfirmation : null;
  const isQuoting = cart.length > 0 && !activeQuoteResult;
  const subtotal = activeServerQuote ? activeServerQuote.subtotal : localSubtotal;
  const fee = activeServerQuote ? activeServerQuote.delivery_fee : localFee;
  const discount = activeServerQuote ? activeServerQuote.discount : 0;
  const estimatedTotal = activeServerQuote ? activeServerQuote.total : Math.max(0, localSubtotal + localFee - discount);

  useEffect(() => {
    if (mobileCheckout && (error || activeConfirmation)) noticeRef.current?.scrollIntoView({ block: "nearest" });
  }, [mobileCheckout, error, activeConfirmation]);

  const suggestedProducts = useMemo(() => {
    const cartIds = new Set(cart.map((item) => item.id));
    const suggestedIds = new Set(
      suggestions.filter((edge) => cartIds.has(edge.source_product_id)).map((edge) => edge.suggested_product_id),
    );
    return products.filter((product) => suggestedIds.has(product.id) && !cartIds.has(product.id)).slice(0, 4);
  }, [cart, products, suggestions]);

  function rotateRequestId() {
    clientRequestIdRef.current = undefined;
  }

  function openCart(trigger: HTMLElement) {
    checkoutTrigger.current = trigger;
    setStep("cart");
  }

  function goBack() {
    if (submitting.current) return;
    if (step === "payment") {
      setStep("cart");
    } else {
      setStep("catalog");
      requestAnimationFrame(() => {
        const trigger = checkoutTrigger.current;
        (trigger?.isConnected && trigger.getClientRects().length ? trigger : mobileBag.current)?.focus({
          preventScroll: true,
        });
      });
    }
  }

  function closeCustomizer() {
    setCustomizing(null);
    requestAnimationFrame(() => {
      const trigger = customizerTrigger.current;
      const fallback = mobileCheckout ? checkoutHeading.current : mobileBag.current;
      (trigger?.isConnected && trigger.getClientRects().length ? trigger : fallback)?.focus({ preventScroll: true });
    });
  }

  const handlePanelKeys = useEffectEvent((event: KeyboardEvent) => {
    const panel = customizing ? customizerRef.current : checkoutRef.current;
    if (panel) keepFocusInPanel(event, panel, customizing ? closeCustomizer : goBack);
  });

  useEffect(() => {
    if (!panelOpen) return;
    const onKey = (event: KeyboardEvent) => handlePanelKeys(event);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [panelOpen]);

  function beginAdd(product: Product, trigger: HTMLElement) {
    if (submitting.current) return;
    if (product.has_variations) {
      const pricing = computeVariablePricing(product.variations ?? []);
      if (pricing.buyableCount <= 0) return;
    } else if (Number(product.available) <= 0) return;
    if (!desktop || product.has_variations || product.option_groups.length) {
      customizerTrigger.current = trigger;
      setCustomizing(product);
    } else add(product, [], null);
  }

  function add(product: Product, optionIds: string[], variation: CatalogVariation | null, quantity = 1) {
    setCart((current) => addItemToStorefrontCart(current, product, optionIds, variation, quantity));
    setPriceChangeConfirmation(null);
    rotateRequestId();
    if (customizing) closeCustomizer();
  }

  function change(cartId: string, delta: number) {
    setCart((current) =>
      current.map((item) =>
        item.cartId === cartId
          ? {
              ...item,
              quantity:
                delta < 0
                  ? Math.max(1, item.quantity + delta)
                  : item.quantity + Math.min(delta, getStorefrontLineCapacity(current, item)),
            }
          : item,
      ),
    );
    setPriceChangeConfirmation(null);
    rotateRequestId();
  }

  function applyCoupon() {
    const trimmed = couponInput.trim().toUpperCase();
    if (!trimmed) return;
    hadCouponAttemptRef.current = true;
    setAppliedCoupon(trimmed);
    recordCheckoutAttemptAction({
      slug: store.slug,
      sessionToken,
      hadCouponAttempt: true,
      couponCode: trimmed,
    }).catch(() => {});
  }

  function removeCoupon() {
    setAppliedCoupon("");
    setCouponInput("");
  }

  function handlePaymentMethodChange(method: "PIX" | "CASH" | "CREDIT_CARD" | "DEBIT_CARD") {
    setPaymentMethod(method);
    if (method !== "CASH") {
      setCashChangeFor("");
    }
  }

  function deliveryDetails() {
    return {
      fulfillment,
      deliveryZoneId: quoteInput.deliveryZoneId,
      address:
        fulfillment === "DELIVERY" ? { street, number, complement, neighborhood: zone?.neighborhood ?? "" } : null,
    };
  }

  function advanceCheckout() {
    if (cart.length === 0 || submitting.current) return;
    const fields = checkoutRef.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
      `[data-delivery] input, [data-delivery] select`,
    );
    if (fields && Array.from(fields).some((field) => !field.reportValidity())) return;
    const delivery = publicOrderDeliverySchema.safeParse(deliveryDetails());
    if (!delivery.success) {
      setError(delivery.error.issues[0]?.message);
      return;
    }
    setError(undefined);
    setStep("payment");
  }

  function executeOrderSubmit(confirmedQuote?: PublicOrderQuote) {
    if (submitting.current || !status.is_open || cart.length === 0) return;
    submitting.current = true;
    quoteRevision.current += 1;
    setIsSubmitting(true);
    setError(undefined);

    startTransition(async () => {
      try {
        const quoteCheck = await quotePublicOrder(quoteInput);
        setQuoteResult({ input: quoteInput, ...quoteCheck });
        const freshQuote = quoteCheck.quote;
        if (!freshQuote) {
          setError(quoteCheck.error ?? "Não foi possível calcular o pedido. Tente novamente.");
          return;
        }
        const issues = freshQuote.issues ?? [];
        if (issues.length > 0) {
          setError(issues.map((issue) => issue.message).join(" "));
          return;
        }
        const shown = confirmedQuote ?? { subtotal, delivery_fee: fee, discount, total: estimatedTotal };
        if (
          !quoteTotalsMatch(shown, freshQuote) ||
          (!confirmedQuote && Math.round(freshQuote.subtotal * 100) !== Math.round(localSubtotal * 100))
        ) {
          setPriceChangeConfirmation({
            input: quoteInput,
            newQuote: freshQuote,
            message:
              "Os valores de itens, entrega ou desconto foram atualizados no catálogo. Revise o novo resumo antes de confirmar.",
          });
          return;
        }
        const payload = {
          slug: store.slug,
          customerName,
          customerPhone,
          ...deliveryDetails(),
          paymentMethod,
          cashChangeFor: paymentMethod === "CASH" && cashChangeFor ? Number(cashChangeFor) : null,
          couponCode: appliedCoupon || undefined,
          notes: notes || undefined,
          checkoutToken: sessionToken,
          expectedTotal: freshQuote.total,
          expectedSubtotal: freshQuote.subtotal,
          expectedDeliveryFee: freshQuote.delivery_fee,
          expectedDiscount: freshQuote.discount,
          clientRequestId: (clientRequestIdRef.current ??= createCheckoutRequestId()),
          items: quoteInput.items,
        };

        const result = await createPublicOrder(payload);

        if (result.code === "PRICE_CHANGED") {
          const fresh = await quotePublicOrder(quoteInput);
          const updatedQuote = fresh.quote ?? result.newQuote;
          if (updatedQuote) {
            setQuoteResult({ input: quoteInput, quote: updatedQuote });
            setPriceChangeConfirmation({
              input: quoteInput,
              newQuote: updatedQuote,
              message:
                result.error ||
                "O valor dos itens, taxa ou cupom foi atualizado pelo sistema. Por favor, revise o novo resumo e confirme.",
            });
          } else {
            setError(result.error);
          }
          return;
        }

        if (result.error) {
          const fresh = await quotePublicOrder(quoteInput);
          if (fresh.quote) setQuoteResult({ input: quoteInput, ...fresh });
          setError(result.error);
        } else if (result.order) {
          setPriceChangeConfirmation(null);
          rotateRequestId();
          setOrder(result.order);
        }
      } catch {
        const message = "Não foi possível confirmar o pedido. Tente novamente.";
        setQuoteResult((current) => (current?.input === quoteInput ? current : { input: quoteInput, error: message }));
        setError(message);
      } finally {
        submitting.current = false;
        setIsSubmitting(false);
      }
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mobileCheckout && step === "cart") return;
    if (mobileCheckout) {
      const delivery = publicOrderDeliverySchema.safeParse(deliveryDetails());
      if (!delivery.success) {
        setError(delivery.error.issues[0]?.message);
        setStep("cart");
        return;
      }
      const controls = event.currentTarget.querySelectorAll<HTMLInputElement>(`[data-payment] input`);
      if (Array.from(controls).some((field) => !field.reportValidity())) return;
    }
    executeOrderSubmit(activeConfirmation?.newQuote);
  }

  if (order) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl items-center p-5">
        <div className="w-full rounded-2xl border bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <ShoppingBag />
          </div>
          <h1 className="mt-5 text-2xl font-bold">Pedido recebido!</h1>
          <p className="text-muted mt-2">
            Pedido {order.number} · {formatCurrency(order.total)}
          </p>
          <Link
            href={`/pedido/${order.public_code}`}
            className="mt-6 inline-flex h-10 items-center rounded-lg px-5 text-sm font-semibold text-white transition hover:opacity-95"
            style={{ backgroundColor: store.accent_color }}
          >
            Acompanhar pedido
          </Link>
        </div>
      </main>
    );
  }

  const logoUrl = store.logo_path ? assetUrl(store.logo_path) : null;
  const bannerUrl = store.banner_path ? assetUrl(store.banner_path) : null;

  return (
    <main
      className={`min-h-screen bg-slate-50 pb-12 ${styles.storefront}`}
      data-has-cart={itemCount > 0}
      style={{ "--store-color": store.accent_color } as React.CSSProperties}
    >
      <header
        className={`bg-[#123d32] text-white ${styles.header}`}
        inert={panelOpen}
        style={
          bannerUrl
            ? {
                backgroundImage: `linear-gradient(rgb(0 0 0 / .55),rgb(0 0 0 / .55)),url(${bannerUrl})`,
                backgroundSize: "cover",
                backgroundPosition: "center",
              }
            : undefined
        }
      >
        <div className={`mx-auto flex min-h-64 max-w-7xl flex-col justify-end p-6 sm:p-10 ${styles.headerContent}`}>
          {logoUrl && (
            <div
              className={`mb-4 h-20 w-20 rounded-2xl bg-white bg-contain bg-center bg-no-repeat shadow ${styles.logo}`}
              style={{ backgroundImage: `url(${logoUrl})` }}
            />
          )}
          <p className={`text-sm font-semibold text-white/70 ${styles.headerDetail}`}>Loja online</p>
          <h1 className="mt-1 text-3xl font-bold sm:text-4xl">{store.name}</h1>
          {store.description && (
            <p className={`mt-3 max-w-2xl text-sm text-white/80 ${styles.headerDetail}`}>{store.description}</p>
          )}
          <p className={`mt-3 text-sm text-white/70 ${styles.headerStatus}`}>
            {status.is_open
              ? `Aberto para pedidos${status.closes_at ? ` · fecha às ${status.closes_at}` : ""}`
              : status.message}
            {store.opening_hours ? ` · ${store.opening_hours}` : ""}
          </p>
          <button
            ref={mobileBag}
            type="button"
            className={styles.bag}
            aria-label={
              itemCount ? `Abrir carrinho, ${itemCount} ${itemCount === 1 ? "item" : "itens"}` : "Abrir carrinho"
            }
            aria-haspopup="dialog"
            onClick={(event) => openCart(event.currentTarget)}
          >
            <ShoppingBag size={21} aria-hidden="true" />
            {itemCount > 0 && <span aria-hidden="true">{itemCount}</span>}
          </button>
        </div>
      </header>
      {!status.is_open && (
        <div
          role="status"
          className={`border-b border-amber-200 bg-amber-50 px-5 py-3 text-center text-sm font-semibold text-amber-900 ${styles.closedStatus}`}
        >
          Loja fechada · {status.next_opening ?? status.message}
        </div>
      )}
      {status.is_open && (
        <div role="status" className={styles.openStatus}>
          Aberto para pedidos{status.closes_at ? ` · fecha às ${status.closes_at}` : ""}
        </div>
      )}

      <div className={`mx-auto mt-7 grid max-w-7xl gap-7 px-4 sm:px-8 lg:grid-cols-[1fr_390px] ${styles.content}`}>
        <div inert={panelOpen}>
          <div className={`mb-6 flex flex-col gap-3 sm:flex-row ${styles.filters}`}>
            <label className="relative flex-1">
              <Search className="absolute top-2.5 left-3 h-5 w-5 text-slate-400" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="pl-10"
                placeholder="Buscar produtos"
                aria-label="Buscar produtos"
              />
            </label>
            <select
              value={categoryId}
              aria-label="Categoria"
              onChange={(event) => setCategoryId(event.target.value)}
              className="h-10 rounded-lg border bg-white px-3 text-sm"
            >
              <option value="all">Todas as categorias</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
          {products.some((product) => product.featured) && categoryId === "all" && !query && (
            <ProductSection
              title="Destaques"
              products={visible.filter((product) => product.featured)}
              assetUrl={assetUrl}
              onAdd={beginAdd}
            />
          )}
          <ProductSection
            title={
              categoryId === "all"
                ? "Todos os produtos"
                : (categories.find((category) => category.id === categoryId)?.name ?? "Produtos")
            }
            products={visible.filter((product) => !product.featured || categoryId !== "all" || Boolean(query))}
            assetUrl={assetUrl}
            onAdd={beginAdd}
          />
        </div>

        <form
          ref={checkoutRef}
          onSubmit={submit}
          noValidate={mobileCheckout}
          className={`h-fit rounded-2xl border bg-white p-5 lg:sticky lg:top-6 ${styles.checkout}`}
          data-step={step}
          role={mobileCheckout ? "dialog" : undefined}
          aria-modal={mobileCheckout || undefined}
          aria-labelledby={mobileCheckout ? "mobile-checkout-title" : undefined}
          inert={Boolean(customizing)}
        >
          <div className={styles.panelHeader}>
            <button
              type="button"
              onClick={goBack}
              disabled={isSubmitting}
              aria-label={step === "payment" ? "Voltar ao carrinho" : "Voltar ao catálogo"}
            >
              <ArrowLeft size={22} aria-hidden="true" />
            </button>
            <h2 id="mobile-checkout-title" ref={checkoutHeading} tabIndex={-1}>
              {step === "payment" ? "Finalizar pedido" : "Seu carrinho"}
            </h2>
          </div>
          <fieldset ref={panelBody} className={styles.panelBody} disabled={isSubmitting}>
            <div className={styles.cartStep}>
              <h2 className={`text-lg font-bold ${styles.desktopOnly}`}>Seu carrinho</h2>
              <div className={`mt-4 space-y-3 ${styles.cartItems}`}>
                {cart.length === 0 ? (
                  <p className="text-muted rounded-lg bg-slate-50 p-5 text-center text-sm">Seu carrinho está vazio.</p>
                ) : (
                  cart.map((item) => (
                    <div key={item.cartId} className={`flex items-center gap-3 text-sm ${styles.cartLine}`}>
                      <div
                        aria-hidden="true"
                        className={styles.cartThumbnail}
                        style={{
                          backgroundImage: item.images.length
                            ? `url(${assetUrl((item.images.find((image) => image.primary) ?? item.images[0]).path)})`
                            : undefined,
                        }}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{item.name}</p>
                        {item.variationValue && (
                          <p className="text-xs font-medium text-slate-700">
                            {item.variationAttribute ? `${item.variationAttribute}: ` : "Variação: "}
                            {item.variationValue}
                          </p>
                        )}
                        {item.optionSummary && (
                          <p className="text-muted line-clamp-2 text-[11px]">Complementos: {item.optionSummary}</p>
                        )}
                        <p className="text-muted text-xs">{formatCurrency(item.unitPrice * item.quantity)}</p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Diminuir quantidade de ${item.name}${item.variationValue ? `, ${item.variationValue}` : ""}`}
                        disabled={item.quantity <= 1 || isSubmitting}
                        onClick={() => change(item.cartId, -1)}
                        className="rounded border p-1 disabled:opacity-50"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span>{item.quantity}</span>
                      <button
                        type="button"
                        aria-label={`Aumentar quantidade de ${item.name}${item.variationValue ? `, ${item.variationValue}` : ""}`}
                        disabled={getStorefrontLineCapacity(cart, item) < 1 || isSubmitting}
                        onClick={() => change(item.cartId, 1)}
                        className="rounded border p-1 disabled:opacity-50"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remover ${item.name}${item.variationValue ? `, ${item.variationValue}` : ""}`}
                        disabled={isSubmitting}
                        onClick={() => {
                          setCart((current) => current.filter((row) => row.cartId !== item.cartId));
                          setPriceChangeConfirmation(null);
                          rotateRequestId();
                        }}
                        className="p-1 text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div data-delivery className={`border-t pt-5 ${styles.cartStep}`}>
              {suggestedProducts.length > 0 && (
                <div className="mb-5">
                  <h3 className="font-semibold">Você também pode gostar</h3>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {suggestedProducts.map((product) => (
                      <button
                        key={product.id}
                        type="button"
                        onClick={(event) => beginAdd(product, event.currentTarget)}
                        className="rounded-lg border p-3 text-left text-xs transition hover:border-[var(--store-color)]"
                      >
                        <span className="block font-semibold">{product.name}</span>
                        <span className="text-muted">{formatCurrency(product.price)}</span>
                        <span className="mt-2 block font-semibold text-[var(--store-color)]">Adicionar</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <h3 className="font-semibold">1. Entrega</h3>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {store.delivery_enabled && (
                  <Choice active={fulfillment === "DELIVERY"} onClick={() => setFulfillment("DELIVERY")}>
                    Entrega
                  </Choice>
                )}
                {store.pickup_enabled && (
                  <Choice active={fulfillment === "PICKUP"} onClick={() => setFulfillment("PICKUP")}>
                    Retirada
                  </Choice>
                )}
                {store.local_enabled && (
                  <Choice active={fulfillment === "LOCAL"} onClick={() => setFulfillment("LOCAL")}>
                    No local
                  </Choice>
                )}
              </div>

              {fulfillment === "DELIVERY" && (
                <div className="mt-4 space-y-3">
                  <label className="block text-xs font-semibold text-slate-700">
                    Área de entrega <span className="text-red-500">*</span>
                    <select
                      required
                      value={zoneId}
                      onChange={(event) => setZoneId(event.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border bg-white px-3 text-sm font-normal text-slate-900"
                    >
                      <option value="">Selecione a sua área</option>
                      {zones.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} ({item.neighborhood}) · {formatCurrency(item.fee)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="grid grid-cols-[1fr_95px] gap-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      Rua <span className="text-red-500">*</span>
                      <Input
                        name="street"
                        required
                        maxLength={150}
                        autoComplete="address-line1"
                        value={street}
                        onChange={(e) => setStreet(e.target.value)}
                        placeholder="Ex: Av. Paulista"
                        className="mt-1 font-normal text-slate-900"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-slate-700">
                      Número <span className="text-red-500">*</span>
                      <Input
                        name="number"
                        required
                        maxLength={30}
                        value={number}
                        onChange={(e) => setNumber(e.target.value)}
                        placeholder="123"
                        className="mt-1 font-normal text-slate-900"
                      />
                    </label>
                  </div>

                  <label className="block text-xs font-semibold text-slate-700">
                    Complemento
                    <Input
                      name="complement"
                      autoComplete="address-line2"
                      maxLength={100}
                      value={complement}
                      onChange={(e) => setComplement(e.target.value)}
                      placeholder="Apto 42, Bloco B"
                      className="mt-1 font-normal text-slate-900"
                    />
                  </label>
                </div>
              )}
            </div>

            <div data-payment className={`border-t pt-5 ${styles.paymentSection}`}>
              <h3 className={`font-semibold ${styles.paymentStep}`}>2. Seus dados e pagamento</h3>
              <div className={`mt-3 space-y-3 ${styles.paymentFields}`}>
                <label className={`block text-xs font-semibold text-slate-700 ${styles.paymentStep}`}>
                  Nome completo <span className="text-red-500">*</span>
                  <Input
                    name="customerName"
                    required
                    minLength={2}
                    maxLength={150}
                    autoComplete="name"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Seu nome"
                    className="mt-1 font-normal text-slate-900"
                  />
                </label>

                <label className={`block text-xs font-semibold text-slate-700 ${styles.paymentStep}`}>
                  WhatsApp / Celular <span className="text-red-500">*</span>
                  <Input
                    name="customerPhone"
                    required
                    minLength={8}
                    maxLength={30}
                    type="tel"
                    autoComplete="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="(11) 99999-9999"
                    className="mt-1 font-normal text-slate-900"
                  />
                </label>

                <label className={`block text-xs font-semibold text-slate-700 ${styles.paymentStep}`}>
                  Forma de pagamento <span className="text-red-500">*</span>
                  <select
                    name="paymentMethod"
                    value={paymentMethod}
                    onChange={(e) =>
                      handlePaymentMethodChange(e.target.value as "PIX" | "CASH" | "CREDIT_CARD" | "DEBIT_CARD")
                    }
                    className="mt-1 h-10 w-full rounded-lg border bg-white px-3 text-sm font-normal text-slate-900"
                  >
                    <option value="PIX">Pix</option>
                    <option value="CASH">Dinheiro</option>
                    <option value="CREDIT_CARD">Cartão de Crédito na entrega</option>
                    <option value="DEBIT_CARD">Cartão de Débito na entrega</option>
                  </select>
                </label>

                {paymentMethod === "CASH" && (
                  <label className={`block text-xs font-semibold text-slate-700 ${styles.paymentStep}`}>
                    Troco para (se dinheiro)
                    <Input
                      name="cashChangeFor"
                      type="number"
                      step="0.01"
                      min="0"
                      value={cashChangeFor}
                      onChange={(e) => setCashChangeFor(e.target.value)}
                      placeholder="Ex: 50.00 (deixe em branco se não precisar)"
                      className="mt-1 font-normal text-slate-900"
                    />
                  </label>
                )}

                {/* Cupom de desconto com aplicação e feedback */}
                <div className={styles.coupon}>
                  <label htmlFor="store-coupon" className="block text-xs font-semibold text-slate-700">
                    Cupom de desconto
                  </label>
                  <div className="mt-1 flex gap-2">
                    <Input
                      name="couponCode"
                      id="store-coupon"
                      maxLength={50}
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value)}
                      placeholder="Código do cupom"
                      className="font-normal text-slate-900 uppercase"
                      disabled={Boolean(appliedCoupon)}
                    />
                    {appliedCoupon ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={removeCoupon}
                        className="border-slate-300 text-xs text-slate-800"
                      >
                        Remover
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={applyCoupon}
                        disabled={!couponInput.trim()}
                        className="border-slate-300 text-xs font-medium text-slate-800"
                      >
                        Aplicar
                      </Button>
                    )}
                  </div>

                  {/* Feedback do cupom */}
                  {appliedCoupon && (
                    <div className="mt-2">
                      {activeServerQuote?.coupon.valid ? (
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          <span>
                            Cupom {appliedCoupon} aplicado: -{formatCurrency(activeServerQuote.coupon.discount)}
                          </span>
                        </div>
                      ) : activeServerQuote?.coupon.message ? (
                        <div className="flex items-center gap-1.5 text-xs text-amber-700">
                          <AlertCircle className="h-4 w-4 shrink-0" />
                          <span>
                            Cupom {appliedCoupon}: {activeServerQuote.coupon.message}
                          </span>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>

                <label className={`block text-xs font-semibold text-slate-700 ${styles.paymentStep}`}>
                  Observações
                  <textarea
                    name="notes"
                    maxLength={500}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="mt-1 min-h-20 w-full rounded-lg border p-3 text-sm font-normal text-slate-900"
                    placeholder="Instruções de entrega, ponto de referência..."
                  />
                </label>
              </div>
            </div>

            {/* Alerta quando itens, área, cupom ou complementos mudarem no carrinho aberto */}
            <div ref={noticeRef} className={styles.checkoutNotices}>
              {mobileCheckout && !status.is_open && (
                <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                  Loja fechada · {status.next_opening ?? status.message}
                </p>
              )}
              {activeServerQuote?.issues && activeServerQuote.issues.length > 0 && (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  <strong className="block font-semibold text-red-900">Revise seu carrinho antes de finalizar:</strong>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {activeServerQuote.issues.map((issue, idx) => (
                      <li key={`${issue.code}-${idx}`}>{issue.message}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Modal / Alerta de confirmação quando preço ou taxas mudam */}
              {activeConfirmation && (
                <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-900">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                    <div className="text-xs">
                      <strong className="block font-semibold text-amber-950">Valores atualizados</strong>
                      <p className="mt-1">{activeConfirmation.message}</p>
                      <div className="mt-2 space-y-1 rounded bg-amber-100/70 p-2 font-mono text-[11px]">
                        <div>Novo subtotal: {formatCurrency(activeConfirmation.newQuote.subtotal)}</div>
                        <div>Nova entrega: {formatCurrency(activeConfirmation.newQuote.delivery_fee)}</div>
                        <div>Novo desconto: {formatCurrency(activeConfirmation.newQuote.discount)}</div>
                        <div className="font-bold text-amber-950">
                          Novo total: {formatCurrency(activeConfirmation.newQuote.total)}
                        </div>
                      </div>
                      <Button
                        type="button"
                        className={`mt-3 h-9 w-full bg-amber-700 px-3 text-xs text-white hover:bg-amber-800 ${styles.desktopOnly}`}
                        disabled={isSubmitting || pending}
                        onClick={() => {
                          if (checkoutRef.current?.reportValidity()) executeOrderSubmit(activeConfirmation.newQuote);
                        }}
                      >
                        Concordar e confirmar com novo valor
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {(error || activeQuoteResult?.error) && (
                <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                  {error || activeQuoteResult?.error}
                </p>
              )}
            </div>
          </fieldset>

          <div className={styles.panelFooter}>
            <div className={`border-t pt-5 ${styles.summary}`} aria-live="polite">
              <div className="flex justify-between text-sm">
                <span>
                  Subtotal ({itemCount} {itemCount === 1 ? "item" : "itens"})
                </span>
                <span>{formatCurrency(subtotal)}</span>
              </div>
              <div className="mt-2 flex justify-between text-sm">
                <span>Entrega</span>
                <span>{fee > 0 ? formatCurrency(fee) : "Grátis"}</span>
              </div>
              <div
                className={`mt-2 flex justify-between text-sm font-semibold ${discount > 0 ? "text-emerald-700" : styles.mobileOnly}`}
              >
                <span className="flex items-center gap-1">
                  <Tag className="h-3.5 w-3.5" /> Desconto{discount > 0 && ` (${appliedCoupon})`}
                </span>
                <span>
                  {discount > 0 ? "-" : ""}
                  {formatCurrency(discount)}
                </span>
              </div>
              <div className="mt-3 flex justify-between text-lg font-bold">
                <span>Total a pagar</span>
                <span>{isQuoting ? "..." : formatCurrency(estimatedTotal)}</span>
              </div>
            </div>
            <Button
              type="button"
              className={`${styles.mobileOnly} ${styles.continueButton} ${styles.primaryAction}`}
              disabled={cart.length === 0 || isSubmitting}
              onClick={advanceCheckout}
            >
              Continuar <ArrowRight size={18} aria-hidden="true" />
            </Button>
            <Button
              type="submit"
              className={`w-full text-base font-semibold text-white shadow-sm ${styles.submitButton} ${styles.primaryAction}`}
              style={{ backgroundColor: "var(--store-button-color, var(--store-color))" }}
              disabled={
                isSubmitting ||
                pending ||
                !status.is_open ||
                cart.length === 0 ||
                (mobileCheckout && isQuoting) ||
                (desktop && Boolean(activeConfirmation))
              }
            >
              <span className={styles.desktopOnly}>
                {isSubmitting || pending ? "Confirmando pedido…" : "Confirmar pedido"}
              </span>
              <span className={styles.mobileOnly}>
                {isSubmitting || pending
                  ? "Confirmando pedido…"
                  : isQuoting
                    ? "Calculando pedido…"
                    : `${activeConfirmation ? "Confirmar novo total" : "Finalizar pedido"} · ${formatCurrency(estimatedTotal)}`}
              </span>
            </Button>
          </div>
        </form>
      </div>

      {customizing && (
        <ProductCustomizer
          panelRef={customizerRef}
          product={customizing}
          cart={cart}
          desktop={desktop}
          assetUrl={assetUrl}
          onClose={closeCustomizer}
          onAdd={add}
        />
      )}

      {itemCount > 0 && (
        <div className={styles.cartBar} inert={panelOpen}>
          <button type="button" aria-haspopup="dialog" onClick={(event) => openCart(event.currentTarget)}>
            <span>
              {itemCount} {itemCount === 1 ? "item" : "itens"}
            </span>
            <strong>Ver carrinho</strong>
            <span>
              {formatCurrency(localSubtotal)} <ArrowRight size={18} aria-hidden="true" />
            </span>
          </button>
        </div>
      )}

      <footer inert={panelOpen} className="text-muted mx-auto mt-12 max-w-7xl border-t px-5 py-8 text-sm">
        <p className="max-w-3xl">{status.store_description ?? store.store_description ?? store.description}</p>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
          {status.instagram_handle && (
            <a
              href={`https://instagram.com/${status.instagram_handle.replace(/^@/, "")}`}
              target="_blank"
              rel="noreferrer"
            >
              Instagram {status.instagram_handle}
            </a>
          )}
          {status.whatsapp_contact && (
            <a href={`https://wa.me/${status.whatsapp_contact.replace(/\D/g, "")}`}>WhatsApp</a>
          )}
          {status.contact_email && <a href={`mailto:${status.contact_email}`}>{status.contact_email}</a>}
          {status.contact_phone && <span>{status.contact_phone}</span>}
        </div>
      </footer>
    </main>
  );
}

function ProductSection({
  title,
  products,
  assetUrl,
  onAdd,
}: {
  title: string;
  products: Product[];
  assetUrl: (path: string) => string;
  onAdd: (product: Product, trigger: HTMLElement) => void;
}) {
  if (!products.length)
    return (
      <div className="text-muted rounded-xl border border-dashed bg-white p-10 text-center text-sm">
        Nenhum produto encontrado.
      </div>
    );
  return (
    <section className="mb-9">
      <h2 className="mb-4 text-xl font-bold">{title}</h2>
      <div className={`grid gap-4 sm:grid-cols-2 xl:grid-cols-3 ${styles.products}`}>
        {products.map((product) => {
          const image = product.images.find((item) => item.primary) ?? product.images[0];
          const isVariable = Boolean(product.has_variations);
          const pricing = isVariable ? computeVariablePricing(product.variations ?? []) : null;
          const soldOut = isVariable ? (pricing?.buyableCount ?? 0) <= 0 : Number(product.available) <= 0;
          const displayPrice = isVariable ? (pricing?.minBuyablePrice ?? Number(product.price)) : Number(product.price);
          const pricePrefix = isVariable && pricing?.hasPriceRange ? "A partir de " : "";
          const availabilityText = isVariable
            ? formatVariationAvailability(product.variation_attribute_name, pricing?.buyableCount ?? 0)
            : soldOut
              ? "Sem estoque"
              : `${Number(product.available)} disponíveis`;
          const buttonLabel = soldOut
            ? "Esgotado"
            : isVariable || product.option_groups.length
              ? "Escolher"
              : "Adicionar";
          return (
            <article
              key={product.id}
              className={`overflow-hidden rounded-xl border bg-white ${styles.product} ${soldOut ? "opacity-75" : ""}`}
            >
              <div
                className="relative aspect-[4/3] bg-slate-100 bg-cover bg-center"
                style={image ? { backgroundImage: `url(${assetUrl(image.path)})` } : undefined}
              >
                {soldOut && (
                  <span className="absolute top-3 left-3 rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold text-white">
                    Esgotado
                  </span>
                )}
              </div>
              <div className={`flex min-h-48 flex-col p-5 ${styles.productBody}`}>
                <h3 className="font-semibold">{product.name}</h3>
                <p className="text-muted mt-2 line-clamp-2 flex-1 text-sm">
                  {product.description || "Produto disponível para pedido."}
                </p>
                <div className={`mt-4 flex items-end justify-between ${styles.productActions}`}>
                  <div>
                    {product.promotional && !isVariable && (
                      <p className="text-muted text-xs line-through">{formatCurrency(product.regular_price)}</p>
                    )}
                    <p className="font-bold text-[var(--store-color)]">
                      {pricePrefix}
                      {formatCurrency(displayPrice)}
                    </p>
                    <p className="text-muted text-xs">{availabilityText}</p>
                  </div>
                  <Button
                    type="button"
                    disabled={soldOut}
                    className={`px-3 ${styles.primaryAction}`}
                    style={{ backgroundColor: "var(--store-button-color, var(--store-color))" }}
                    onClick={(event) => onAdd(product, event.currentTarget)}
                  >
                    {!soldOut && <Plus className="h-4 w-4" />}
                    <span className={styles.desktopOnly}>{buttonLabel}</span>
                    <span className={styles.mobileOnly}>{soldOut ? "Esgotado" : "Escolher"}</span>
                  </Button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function ProductCustomizer({
  panelRef,
  product,
  cart,
  desktop,
  assetUrl,
  onClose,
  onAdd,
}: {
  panelRef: RefObject<HTMLDivElement | null>;
  product: Product;
  cart: CartItem[];
  desktop: boolean;
  assetUrl: (path: string) => string;
  onClose: () => void;
  onAdd: (product: Product, optionIds: string[], variation: CatalogVariation | null, quantity: number) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const added = useRef(false);
  const [requestedQuantity, setRequestedQuantity] = useState(1);
  useLayoutEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const isVariable = Boolean(product.has_variations);
  const variations = useMemo(() => (product.variations ?? []).filter((v) => v.active), [product.variations]);
  const [selectedVariationId, setSelectedVariationId] = useState<string | null>(() => {
    if (!isVariable) return null;
    const firstBuyable = variations.find((v) => Number(v.available) > 0);
    return firstBuyable?.id ?? null;
  });
  const selectedVariation = isVariable ? (variations.find((v) => v.id === selectedVariationId) ?? null) : null;

  const [selected, setSelected] = useState<string[]>([]);
  const invalidOptions = product.option_groups.some((group) => {
    const count = group.options.filter((option) => selected.includes(option.id)).length;
    return count < group.minimum || count > group.maximum;
  });
  const invalidVariation = isVariable && (!selectedVariation || Number(selectedVariation.available) <= 0);

  function toggle(group: OptionGroup, id: string) {
    setSelected((current) => {
      const has = current.includes(id);
      if (has) return current.filter((value) => value !== id);
      const selectedInGroup = group.options.filter((option) => current.includes(option.id));
      if (group.maximum === 1)
        return [...current.filter((value) => !group.options.some((option) => option.id === value)), id];
      if (selectedInGroup.length >= group.maximum) return current;
      return [...current, id];
    });
  }

  const image = product.images.find((item) => item.primary) ?? product.images[0];
  const extra = product.option_groups
    .flatMap((group) => group.options)
    .filter((option) => selected.includes(option.id))
    .reduce((sum, option) => sum + Number(option.price_delta), 0);
  const basePrice = selectedVariation ? Number(selectedVariation.price) : Number(product.price);
  const variationId = selectedVariation?.id ?? null;
  const available = selectedVariation?.available ?? product.available;
  const lineId = buildStorefrontCartId(product.id, variationId, selected);
  const matchingLine = cart.find((line) => line.cartId === lineId);
  const maxOrderQty = Math.min(
    999 - (matchingLine?.quantity ?? 0),
    getStorefrontCartCapacity(cart, product, variationId, available),
  );
  const quantity = desktop ? 1 : Math.max(1, Math.min(requestedQuantity, maxOrderQty));
  const invalid = invalidOptions || invalidVariation || maxOrderQty < 1;

  return (
    <div
      className={`fixed inset-0 z-50 grid place-items-end bg-black/40 p-0 sm:place-items-center sm:p-5 ${styles.customizerBackdrop}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={`max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white p-6 shadow-xl sm:max-w-xl sm:rounded-2xl ${styles.customizer}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="customizer-title"
      >
        <div className={styles.customizerBody}>
          <div className="flex items-start justify-between gap-4">
            <div>
              {image && (
                <div
                  className="mb-4 aspect-[3/1] rounded-xl bg-cover bg-center"
                  style={{ backgroundImage: `url(${assetUrl(image.path)})` }}
                />
              )}
              <h2 id="customizer-title" ref={heading} tabIndex={-1} className="text-xl font-bold">
                {product.name}
              </h2>
              <p className="text-muted mt-1 text-sm">{product.description}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar opções do produto"
              className="rounded-lg p-2 hover:bg-slate-100"
            >
              <X aria-hidden="true" />
            </button>
          </div>

          <div className="mt-5 space-y-5">
            {isVariable && (
              <fieldset>
                <legend className="font-semibold">
                  {product.variation_attribute_name || "Variação"}{" "}
                  <span className="text-xs font-normal text-red-600">* obrigatório</span>
                </legend>
                <div className="mt-2 space-y-2">
                  {variations.map((variation) => {
                    const varSoldOut = Number(variation.available) <= 0;
                    return (
                      <label
                        key={variation.id}
                        className={`flex items-center justify-between rounded-lg border p-3 text-sm ${
                          varSoldOut
                            ? "cursor-not-allowed bg-slate-50 opacity-60"
                            : "cursor-pointer hover:border-slate-400"
                        }`}
                      >
                        <span className="flex items-center gap-3">
                          <input
                            type="radio"
                            name={`variation-${product.id}`}
                            disabled={varSoldOut}
                            checked={selectedVariationId === variation.id}
                            onChange={() => {
                              setSelectedVariationId(variation.id);
                              setRequestedQuantity(quantity);
                            }}
                          />
                          <span>
                            <span className="font-medium">{variation.attribute_value}</span>
                            <span className="text-muted ml-2 text-xs">
                              {varSoldOut ? "Esgotado" : `${Number(variation.available)} disponíveis`}
                            </span>
                          </span>
                        </span>
                        <span className="font-semibold">
                          {varSoldOut ? "Esgotado" : formatCurrency(variation.price)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            )}

            {product.option_groups.map((group) => (
              <fieldset key={group.id}>
                <legend className="font-semibold">
                  {group.name}{" "}
                  <span className="text-muted text-xs font-normal">
                    {group.minimum > 0
                      ? `Obrigatório · escolha de ${group.minimum} a ${group.maximum}`
                      : `Opcional · até ${group.maximum}`}
                  </span>
                </legend>
                <div className="mt-2 space-y-2">
                  {group.options.map((option) => (
                    <label key={option.id} className="flex items-center justify-between rounded-lg border p-3 text-sm">
                      <span className="flex items-center gap-3">
                        <input
                          type={group.maximum === 1 && (desktop || group.minimum > 0) ? "radio" : "checkbox"}
                          name={group.id}
                          checked={selected.includes(option.id)}
                          onChange={() => toggle(group, option.id)}
                        />
                        {option.name}
                      </span>
                      {Number(option.price_delta) !== 0 && (
                        <span>
                          {Number(option.price_delta) > 0 ? "+ " : ""}
                          {formatCurrency(option.price_delta)}
                        </span>
                      )}
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        </div>

        <div className={`mt-6 flex items-center justify-between border-t pt-5 ${styles.customizerFooter}`}>
          <div>
            <strong className="block">{formatCurrency(basePrice + extra)}</strong>
            <span className="text-muted text-[11px]">
              {maxOrderQty > 0 ? `Limite atual: ${maxOrderQty} un.` : "Limite atingido"}
            </span>
          </div>
          <div className={styles.quantity} role="group" aria-label="Quantidade">
            <button
              type="button"
              aria-label="Diminuir quantidade"
              disabled={quantity <= 1}
              onClick={() => setRequestedQuantity(quantity - 1)}
            >
              <Minus size={16} aria-hidden="true" />
            </button>
            <output aria-label="Quantidade selecionada">{quantity}</output>
            <button
              type="button"
              aria-label="Aumentar quantidade"
              disabled={quantity >= maxOrderQty}
              onClick={() => setRequestedQuantity(quantity + 1)}
            >
              <Plus size={16} aria-hidden="true" />
            </button>
          </div>
          <Button
            type="button"
            className={`${styles.primaryAction} ${styles.addButton}`}
            disabled={invalid}
            onClick={() => {
              if (added.current) return;
              added.current = true;
              onAdd(product, selected, selectedVariation, quantity);
            }}
          >
            <span className={styles.desktopOnly}>Adicionar ao carrinho</span>
            <span className={styles.mobileOnly}>Adicionar · {formatCurrency((basePrice + extra) * quantity)}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}

function Choice({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-lg border px-2 py-2 text-xs font-semibold ${
        active ? "border-[var(--store-color)] bg-slate-50 text-[var(--store-color)]" : "bg-white"
      }`}
    >
      {children}
    </button>
  );
}

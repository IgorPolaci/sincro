"use client";

import Link from "next/link";
import { FormEvent, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { normalizeProductSlug, suggestProductSlug } from "@/lib/slug";
import { createEcommerceProductSchema, extractZodFieldErrors } from "@/lib/validations/ecommerce";
import {
  createEmptyVariationRow,
  VariationsEditor,
  type LinkableProductOption,
  type VariationDraftRow,
} from "./variations-editor";
import {
  createEcommerceProduct,
  registerEcommerceImage,
  type EcommerceFieldErrors,
} from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Category = { id: string; name: string };

type CreatedRecord = {
  productId: string | null;
  listingId: string | null;
  published: boolean;
};

const FIELD_FOCUS_ORDER = [
  "name",
  "sku",
  "barcode",
  "salePrice",
  "costPrice",
  "initialStock",
  "minimumStock",
  "unit",
  "location",
  "isAccessory",
  "internalDescription",
  "images",
  "displayName",
  "slug",
  "categoryId",
  "onlinePrice",
  "promotionalPrice",
  "maxPerOrder",
  "seoTitle",
  "shortDescription",
  "description",
  "seoDescription",
] as const;

export function NewEcommerceProductForm({
  categories,
  linkableProducts = [],
  organizationId,
  businessUnitId,
  canManageStorefront = true,
  canAddInitialStock = true,
  returnHref = "/ecommerce/produtos",
  origin = "ecommerce",
}: {
  categories: Category[];
  linkableProducts?: LinkableProductOption[];
  organizationId: string;
  businessUnitId: string;
  canManageStorefront?: boolean;
  canAddInitialStock?: boolean;
  returnHref?: string;
  origin?: "produtos" | "ecommerce";
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const clientRequestIdRef = useRef<string | null>(null);
  const submittingRef = useRef(false);
  const uploadedImageIndicesRef = useRef<Set<number>>(new Set());

  const [pending, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [slug, setSlug] = useState("");
  const [isSlugManual, setIsSlugManual] = useState(false);
  const [isPublished, setIsPublished] = useState(false);
  const [hasVariations, setHasVariations] = useState(false);
  const [variationAttributeName, setVariationAttributeName] = useState("Sabor");
  const [variationRows, setVariationRows] = useState<VariationDraftRow[]>([createEmptyVariationRow()]);

  const [fieldErrors, setFieldErrors] = useState<EcommerceFieldErrors>({});
  const [error, setError] = useState<string>();
  const [progress, setProgress] = useState<string>();
  const [createdRecord, setCreatedRecord] = useState<CreatedRecord | null>(null);

  const normalizedSlugPreview = normalizeProductSlug(slug);
  const showSlugNormalizedPreview =
    slug.trim() !== "" && normalizedSlugPreview !== slug.trim();

  function focusField(fieldName: string) {
    const element = formRef.current?.querySelector<HTMLElement>(`[name="${fieldName}"]`);
    if (element) {
      element.focus();
    }
  }

  function focusFirstInvalidField(errors: EcommerceFieldErrors) {
    const firstKey =
      FIELD_FOCUS_ORDER.find((field) => Boolean(errors[field])) ?? Object.keys(errors)[0];
    if (firstKey) {
      focusField(firstKey);
    }
  }

  function clearFieldError(fieldName: string) {
    setFieldErrors((current) => {
      if (!current[fieldName]) return current;
      const next = { ...current };
      delete next[fieldName];
      return next;
    });
  }

  function resolveDestination(record: CreatedRecord): string {
    if (!canManageStorefront || (origin === "produtos" && !record.published)) {
      if (record.productId) return `/produtos/${record.productId}`;
    }
    if (record.listingId) return `/ecommerce/produtos/${record.listingId}`;
    if (record.productId) return `/produtos/${record.productId}`;
    return returnHref;
  }

  function handleNameChange(nextName: string) {
    setName(nextName);
    clearFieldError("name");
    if (canManageStorefront && !isSlugManual) {
      setSlug(suggestProductSlug(displayName, nextName));
      clearFieldError("slug");
    }
  }

  function handleDisplayNameChange(nextDisplayName: string) {
    setDisplayName(nextDisplayName);
    clearFieldError("displayName");
    if (canManageStorefront && !isSlugManual) {
      setSlug(suggestProductSlug(nextDisplayName, name));
      clearFieldError("slug");
    }
  }

  function handleSlugChange(nextSlug: string) {
    setSlug(nextSlug);
    setIsSlugManual(true);
    clearFieldError("slug");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current || pending) return;

    const form = event.currentTarget;
    const values = new FormData(form);
    const fileInput = form.elements.namedItem("images") as HTMLInputElement | null;
    const rawFiles = fileInput?.files?.length ? Array.from(fileInput.files) : values.getAll("images");
    const images = canManageStorefront
      ? rawFiles.filter((item): item is File => item instanceof File && item.size > 0)
      : [];

    if (images.length > 6) {
      const nextErrors: EcommerceFieldErrors = { images: "Envie no máximo 6 imagens." };
      setFieldErrors(nextErrors);
      setError("Envie no máximo 6 imagens.");
      focusFirstInvalidField(nextErrors);
      return;
    }
    if (
      images.some(
        (image) =>
          !["image/jpeg", "image/png", "image/webp"].includes(image.type) || image.size > 5 * 1024 * 1024,
      )
    ) {
      const message = "Use até 6 imagens JPG, PNG ou WebP com no máximo 5 MB cada.";
      const nextErrors: EcommerceFieldErrors = { images: message };
      setFieldErrors(nextErrors);
      setError(message);
      focusFirstInvalidField(nextErrors);
      return;
    }

    if (!clientRequestIdRef.current) {
      clientRequestIdRef.current = crypto.randomUUID();
    }

    const payload = {
      name: values.get("name"),
      sku: values.get("sku"),
      barcode: values.get("barcode"),
      location: values.get("location"),
      isAccessory: values.get("isAccessory") === "on",
      internalDescription: values.get("internalDescription"),
      costPrice: values.get("costPrice"),
      salePrice: values.get("salePrice"),
      minimumStock: values.get("minimumStock"),
      initialStock: canAddInitialStock && !hasVariations ? values.get("initialStock") : 0,
      unit: values.get("unit"),
      clientRequestId: clientRequestIdRef.current,
      hasVariations: canManageStorefront && hasVariations,
      variationAttributeName: canManageStorefront && hasVariations ? variationAttributeName : "",
      variations:
        canManageStorefront && hasVariations
          ? variationRows.map((row) => ({
              existingProductId: row.existingProductId || undefined,
              attributeValue: row.attributeValue,
              sku: row.sku,
              barcode: row.barcode || undefined,
              priceOverride: row.priceOverride === "" ? null : row.priceOverride,
              minimumStock: row.minimumStock || "0",
              initialStock: canAddInitialStock ? row.initialStock || "0" : "0",
              active: row.active,
            }))
          : [],
      displayName: canManageStorefront ? values.get("displayName") : "",
      slug: canManageStorefront ? values.get("slug") : "",
      categoryId: canManageStorefront ? values.get("categoryId") : "",
      onlinePrice: canManageStorefront ? values.get("onlinePrice") : "",
      promotionalPrice: canManageStorefront ? values.get("promotionalPrice") : "",
      maxPerOrder: canManageStorefront ? values.get("maxPerOrder") : "",
      seoTitle: canManageStorefront ? values.get("seoTitle") : "",
      shortDescription: canManageStorefront ? values.get("shortDescription") : "",
      description: canManageStorefront ? values.get("description") : "",
      seoDescription: canManageStorefront ? values.get("seoDescription") : "",
      isPublished: canManageStorefront ? values.get("isPublished") === "on" : false,
      isFeatured: canManageStorefront ? values.get("isFeatured") === "on" : false,
    };

    if (!createdRecord) {
      const clientParsed = createEcommerceProductSchema.safeParse(payload);
      if (!clientParsed.success) {
        const extracted = extractZodFieldErrors(clientParsed.error);
        setFieldErrors(extracted.fieldErrors);
        setError(extracted.error);
        focusFirstInvalidField(extracted.fieldErrors);
        return;
      }
    }

    setError(undefined);
    setFieldErrors({});
    submittingRef.current = true;

    startTransition(async () => {
      try {
        let activeRecord = createdRecord;
        if (!activeRecord) {
          setProgress("Salvando produto…");
          const result = await createEcommerceProduct(payload);
          if (result.error || (!result.listingId && !result.productId)) {
            const nextErrors = result.fieldErrors ?? {};
            setFieldErrors(nextErrors);
            setError(result.error ?? "Não foi possível criar o produto.");
            setProgress(undefined);
            focusFirstInvalidField(nextErrors);
            return;
          }
          activeRecord = {
            productId: result.productId ?? null,
            listingId: result.listingId ?? null,
            published: Boolean(result.published),
          };
        }

        if (canManageStorefront && images.length > 0 && activeRecord.listingId) {
          const supabase = createClient();
          const altBase = String(values.get("displayName") || values.get("name") || "").trim();
          for (let index = 0; index < images.length; index++) {
            if (uploadedImageIndicesRef.current.has(index)) continue;

            const image = images[index];
            setProgress(`Enviando imagem ${index + 1} de ${images.length}…`);
            const extension: { [key: string]: string } = {
              "image/jpeg": "jpg",
              "image/png": "png",
              "image/webp": "webp",
            };
            const path = `${organizationId}/${businessUnitId}/${activeRecord.listingId}/${crypto.randomUUID()}.${extension[image.type]}`;
            const { error: uploadError } = await supabase.storage
              .from("storefront-assets")
              .upload(path, image, { contentType: image.type, upsert: false });
            if (uploadError) {
              setCreatedRecord(activeRecord);
              setError(
                "Produto cadastrado sem duplicação, mas uma imagem falhou no envio. Tente enviar novamente ou continue para a edição.",
              );
              setProgress(undefined);
              return;
            }
            const registered = await registerEcommerceImage({
              listingId: activeRecord.listingId,
              storagePath: path,
              altText: altBase,
              isPrimary: index === 0 && uploadedImageIndicesRef.current.size === 0,
            });
            if (registered.error) {
              await supabase.storage.from("storefront-assets").remove([path]);
              setCreatedRecord(activeRecord);
              setError(
                "Produto cadastrado sem duplicação, mas uma imagem não pôde ser registrada. Tente novamente ou continue para a edição.",
              );
              setProgress(undefined);
              return;
            }
            uploadedImageIndicesRef.current.add(index);
          }
        }

        router.push(resolveDestination(activeRecord));
        router.refresh();
      } finally {
        submittingRef.current = false;
      }
    });
  }

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="space-y-8">
      <Section title="1. Dados internos do produto">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            name="name"
            label="Nome do produto"
            required
            value={name}
            onChange={(event) => handleNameChange(event.target.value)}
            error={fieldErrors.name}
          />
          <Field
            name="sku"
            label="SKU"
            required
            onChange={() => clearFieldError("sku")}
            error={fieldErrors.sku}
          />
          <Field
            name="barcode"
            label="Código de barras"
            maxLength={80}
            placeholder="Opcional (preserva zeros iniciais)"
            onChange={() => clearFieldError("barcode")}
            error={fieldErrors.barcode}
          />
          <Field
            name="unit"
            label="Unidade de medida"
            defaultValue="UN"
            required
            maxLength={10}
            placeholder="Ex.: UN, CX, KG"
            hint="Sigla da embalagem (ex.: UN, CX, KG) — não é a quantidade em estoque."
            onChange={() => clearFieldError("unit")}
            error={fieldErrors.unit}
          />
          <Field
            name="salePrice"
            label="Preço de venda (balcão/PDV)"
            type="number"
            step="0.01"
            defaultValue="0"
            required
            onChange={() => clearFieldError("salePrice")}
            error={fieldErrors.salePrice}
          />
          <Field
            name="costPrice"
            label="Preço de custo"
            type="number"
            step="0.01"
            defaultValue="0"
            required
            onChange={() => clearFieldError("costPrice")}
            error={fieldErrors.costPrice}
          />
          {canAddInitialStock && !hasVariations && (
            <Field
              name="initialStock"
              label="Estoque inicial"
              type="number"
              step="0.001"
              defaultValue="0"
              hint="Quantidade disponível ao cadastrar (gera entrada inicial no estoque). Para vender no site, informe acima de 0."
              onChange={() => clearFieldError("initialStock")}
              error={fieldErrors.initialStock}
            />
          )}
          <Field
            name="minimumStock"
            label="Estoque mínimo"
            type="number"
            step="0.001"
            defaultValue="0"
            required
            onChange={() => clearFieldError("minimumStock")}
            error={fieldErrors.minimumStock}
          />
          <Field
            name="location"
            label="Localização"
            maxLength={80}
            placeholder="Ex.: Corredor B, Prateleira 2"
            onChange={() => clearFieldError("location")}
            error={fieldErrors.location}
          />
        </div>

        <label className="mt-4 flex items-center gap-3 rounded-lg border bg-slate-50 px-4 py-3 text-sm font-medium">
          <input
            name="isAccessory"
            type="checkbox"
            defaultChecked={false}
            className="h-4 w-4 rounded border-slate-300"
          />
          <span>Classificar como acessório no catálogo</span>
        </label>

        <div className="mt-4">
          <label className="block text-sm font-medium">
            Descrição interna do produto
            <textarea
              name="internalDescription"
              maxLength={2000}
              onChange={() => clearFieldError("internalDescription")}
              placeholder="Detalhes internos para equipe e estoque (até 2.000 caracteres)."
              aria-invalid={Boolean(fieldErrors.internalDescription)}
              className="mt-2 min-h-24 w-full rounded-lg border p-3 text-sm"
            />
          </label>
          <FieldErrorMessage message={fieldErrors.internalDescription} />
        </div>
      </Section>

      {canManageStorefront ? (
        <>
          <Section title="2. Imagens">
            <label className="block text-sm font-medium">
              Fotos do produto
              <input
                name="images"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                onChange={() => {
                  uploadedImageIndicesRef.current.clear();
                  clearFieldError("images");
                }}
                aria-invalid={Boolean(fieldErrors.images)}
                className="mt-2 block w-full rounded-lg border bg-white p-2 text-sm"
              />
            </label>
            <FieldErrorMessage message={fieldErrors.images} />
            <p className="text-muted mt-2 text-xs">
              Até 6 imagens; a primeira será a principal. JPG, PNG ou WebP, até 5 MB cada.
            </p>
          </Section>

          <Section title="3. Configurações do site (loja online)">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-slate-50 px-4 py-3">
              <div className="flex flex-wrap gap-5">
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input
                    name="isPublished"
                    type="checkbox"
                    checked={isPublished}
                    onChange={(event) => {
                      setIsPublished(event.target.checked);
                      clearFieldError("displayName");
                      clearFieldError("slug");
                      clearFieldError("onlinePrice");
                    }}
                    className="h-4 w-4"
                  />
                  <span>Publicar no site</span>
                </label>
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input name="isFeatured" type="checkbox" className="h-4 w-4" />
                  <span>Produto em destaque</span>
                </label>
              </div>
              <span className="text-muted text-xs">
                {isPublished
                  ? "Será publicado na vitrine ao salvar (nome comercial, endereço e preço online obrigatórios)."
                  : "Modo interno: campos da vitrine são opcionais e o produto permanece fora do site."}
              </span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                name="displayName"
                label={isPublished ? "Nome comercial" : "Nome comercial (opcional)"}
                required={isPublished}
                value={displayName}
                onChange={(event) => handleDisplayNameChange(event.target.value)}
                placeholder={isPublished ? "Ex.: Cabo USB-C Áudio 2 m" : "Se vazio, usa o nome interno"}
                error={fieldErrors.displayName}
              />

              <div>
                <Field
                  name="slug"
                  label={isPublished ? "Endereço (slug)" : "Endereço (slug, opcional)"}
                  required={isPublished}
                  value={slug}
                  onChange={(event) => handleSlugChange(event.target.value)}
                  placeholder="ex.: cabo-usb-c-audio-2-m"
                  error={fieldErrors.slug}
                />
                {showSlugNormalizedPreview && (
                  <p className="text-muted mt-1 text-xs">
                    {normalizedSlugPreview
                      ? `Endereço normalizado: /${normalizedSlugPreview}`
                      : "Informe ao menos 2 letras ou números para formar o endereço."}
                  </p>
                )}
                {!slug.trim() && (
                  <p className="text-muted mt-1 text-xs">
                    Se ficar vazio ao salvar, será gerado pelo nome comercial ou pelo nome do produto.
                  </p>
                )}
              </div>

              <div>
                <label className="text-sm font-medium">
                  Categoria
                  <select
                    name="categoryId"
                    onChange={() => clearFieldError("categoryId")}
                    aria-invalid={Boolean(fieldErrors.categoryId)}
                    className="mt-2 h-10 w-full rounded-lg border bg-white px-3 text-sm"
                  >
                    <option value="">Sem categoria</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                </label>
                <FieldErrorMessage message={fieldErrors.categoryId} />
              </div>

              <Field
                name="onlinePrice"
                label={isPublished ? "Preço online" : "Preço online (opcional)"}
                type="number"
                step="0.01"
                required={isPublished}
                placeholder={isPublished ? "0.00" : "Se vazio, usa o preço de venda"}
                onChange={() => clearFieldError("onlinePrice")}
                error={fieldErrors.onlinePrice}
              />
              <Field
                name="promotionalPrice"
                label="Preço promocional"
                type="number"
                step="0.01"
                onChange={() => clearFieldError("promotionalPrice")}
                error={fieldErrors.promotionalPrice}
              />
              <Field
                name="maxPerOrder"
                label="Limite por pedido"
                type="number"
                step="0.001"
                onChange={() => clearFieldError("maxPerOrder")}
                error={fieldErrors.maxPerOrder}
              />
              <Field
                name="seoTitle"
                label="Título SEO"
                maxLength={70}
                onChange={() => clearFieldError("seoTitle")}
                error={fieldErrors.seoTitle}
              />
            </div>

            <div className="mt-4">
              <label className="block text-sm font-medium">
                Descrição curta
                <textarea
                  name="shortDescription"
                  maxLength={300}
                  onChange={() => clearFieldError("shortDescription")}
                  aria-invalid={Boolean(fieldErrors.shortDescription)}
                  className="mt-2 min-h-20 w-full rounded-lg border p-3 text-sm"
                />
              </label>
              <FieldErrorMessage message={fieldErrors.shortDescription} />
            </div>

            <div className="mt-4">
              <label className="block text-sm font-medium">
                Descrição pública (vitrine)
                <textarea
                  name="description"
                  maxLength={5000}
                  onChange={() => clearFieldError("description")}
                  placeholder="Descrição exibida aos clientes na loja online (até 5.000 caracteres)."
                  aria-invalid={Boolean(fieldErrors.description)}
                  className="mt-2 min-h-32 w-full rounded-lg border p-3 text-sm"
                />
              </label>
              <FieldErrorMessage message={fieldErrors.description} />
            </div>

            <div className="mt-4">
              <label className="block text-sm font-medium">
                Descrição SEO
                <textarea
                  name="seoDescription"
                  maxLength={170}
                  onChange={() => clearFieldError("seoDescription")}
                  aria-invalid={Boolean(fieldErrors.seoDescription)}
                  className="mt-2 min-h-20 w-full rounded-lg border p-3 text-sm"
                />
              </label>
              <FieldErrorMessage message={fieldErrors.seoDescription} />
            </div>

            <p className="text-muted mt-3 text-xs">
              Complementos e produtos relacionados podem ser configurados após salvar.
            </p>
          </Section>

          <Section title="4. Variações (opcional)">
            <label className="flex items-center gap-3 rounded-lg border bg-slate-50 px-4 py-3 text-sm font-medium">
              <input
                type="checkbox"
                checked={hasVariations}
                onChange={(event) => {
                  setHasVariations(event.target.checked);
                  clearFieldError("variationAttributeName");
                  clearFieldError("variations");
                }}
                className="h-4 w-4 rounded border-slate-300"
              />
              <span>Este produto possui variações?</span>
            </label>
            {hasVariations ? (
              <div className="mt-4">
                <p className="text-muted mb-4 text-xs">
                  O anúncio fica unificado neste cadastro e cada variação possui SKU e estoque próprios na loja.
                </p>
                <VariationsEditor
                  mode="create"
                  attributeName={variationAttributeName}
                  onAttributeNameChange={(val) => {
                    setVariationAttributeName(val);
                    clearFieldError("variationAttributeName");
                  }}
                  rows={variationRows}
                  onRowsChange={(nextRows) => {
                    setVariationRows(nextRows);
                    clearFieldError("variations");
                  }}
                  linkableProducts={linkableProducts}
                  canAddInitialStock={canAddInitialStock}
                  error={fieldErrors.variationAttributeName || fieldErrors.variations}
                />
              </div>
            ) : (
              <p className="text-muted mt-3 text-xs">
                Desligado para produto simples com SKU e estoque únicos. Ative para gerenciar sabores, cores ou tamanhos.
              </p>
            )}
          </Section>
        </>
      ) : (
        <section className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-sm text-slate-700">
          <p className="font-semibold text-slate-900">Cadastro interno</p>
          <p className="mt-1">
            Este produto será criado apenas para uso interno da loja (PDV e estoque), fora da vitrine online. A
            publicação e configurações do site exigem permissão de gestão do e-commerce.
          </p>
        </section>
      )}

      {progress && <p className="text-primary text-sm">{progress}</p>}
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3">
        <Link
          href={returnHref}
          className="inline-flex h-10 items-center rounded-lg border bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Cancelar
        </Link>
        {createdRecord && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              router.push(resolveDestination(createdRecord));
              router.refresh();
            }}
          >
            Continuar para o produto
          </Button>
        )}
        <Button type="submit" disabled={pending}>
          {pending
            ? "Salvando…"
            : createdRecord
              ? "Tentar enviar imagens novamente"
              : "Cadastrar produto"}
        </Button>
      </div>
    </form>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border p-5">
      <h2 className="mb-5 font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Field({
  name,
  label,
  type = "text",
  step,
  defaultValue,
  value,
  onChange,
  required,
  maxLength,
  placeholder,
  hint,
  error,
}: {
  name: string;
  label: string;
  type?: string;
  step?: string;
  defaultValue?: string;
  value?: string;
  onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void;
  required?: boolean;
  maxLength?: number;
  placeholder?: string;
  hint?: string;
  error?: string;
}) {
  return (
    <div>
      <label className="block text-sm font-medium">
        {label}
        <Input
          name={name}
          type={type}
          step={step}
          defaultValue={value === undefined ? defaultValue : undefined}
          value={value}
          onChange={onChange}
          required={required}
          maxLength={maxLength}
          placeholder={placeholder}
          aria-invalid={Boolean(error)}
          className={`mt-2 ${error ? "border-red-500 focus-visible:ring-red-500" : ""}`}
        />
      </label>
      {hint && <span className="text-muted mt-1 block text-xs">{hint}</span>}
      <FieldErrorMessage message={error} />
    </div>
  );
}

function FieldErrorMessage({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <span role="alert" className="mt-1 block text-xs text-red-600">
      {message}
    </span>
  );
}

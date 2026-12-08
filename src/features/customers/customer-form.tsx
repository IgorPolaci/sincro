"use client";

import { useRef, useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Copy, Loader2, MapPin } from "lucide-react";
import {
  UF_LIST,
  formatCep,
  formatDocument,
  formatPhoneBr,
  onlyDigits,
} from "@/lib/br-documents";
import { customerSchema, type CustomerInput } from "@/lib/validations/customer";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  createCustomer,
  saveCustomerInline,
  updateCustomer,
  type InlineCustomerResult,
} from "./actions";
import { lookupCep } from "./cep";

type CustomerFormProps = {
  mode?: "create" | "edit";
  customerId?: string;
  initial?: Partial<CustomerInput>;
  onSuccess?: (result: InlineCustomerResult) => void;
  onCancel?: () => void;
};

export function CustomerForm({
  mode = "create",
  customerId,
  initial,
  onSuccess,
  onCancel,
}: CustomerFormProps) {
  const [pending, start] = useTransition();
  const [serverError, setServerError] = useState<string>();
  const [cepLoading, setCepLoading] = useState(false);
  const [cepHint, setCepHint] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [lastQueriedCep, setLastQueriedCep] = useState(() =>
    onlyDigits(initial?.address?.zip_code),
  );

  const initialType = initial?.type ?? "PERSON";

  const {
    register,
    handleSubmit,
    setValue,
    getValues,
    setFocus,
    control,
    formState: { errors },
  } = useForm<CustomerInput>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      type: initialType,
      name: initial?.name ?? "",
      legal_name: initial?.legal_name ?? "",
      document: formatDocument(initial?.document, initialType),
      phone: formatPhoneBr(initial?.phone),
      whatsapp: formatPhoneBr(initial?.whatsapp),
      email: initial?.email ?? "",
      notes: initial?.notes ?? "",
      address: {
        zip_code: formatCep(initial?.address?.zip_code),
        street: initial?.address?.street ?? "",
        number: initial?.address?.number ?? "",
        complement: initial?.address?.complement ?? "",
        neighborhood: initial?.address?.neighborhood ?? "",
        city: initial?.address?.city ?? "",
        state: initial?.address?.state ?? "",
      },
    },
  });

  const customerType = useWatch({ control, name: "type" }) ?? "PERSON";
  const numberValue = useWatch({ control, name: "address.number" }) ?? "";
  const noNumber = numberValue.trim().toUpperCase() === "S/N";

  async function handleCepChange(rawValue: string) {
    const formatted = formatCep(rawValue);
    setValue("address.zip_code", formatted, { shouldDirty: true });
    const digits = onlyDigits(formatted);

    if (digits.length < 8) {
      setCepHint(null);
      return;
    }

    if (digits === lastQueriedCep) return;
    setLastQueriedCep(digits);

    setCepLoading(true);
    setCepHint(null);
    try {
      const result = await lookupCep(digits);
      if (!("city" in result)) {
        setCepHint("CEP não localizado. Preencha manualmente.");
        return;
      }
      if (result.street) setValue("address.street", result.street, { shouldDirty: true, shouldValidate: true });
      if (result.neighborhood) {
        setValue("address.neighborhood", result.neighborhood, { shouldDirty: true });
      }
      if (result.complement && !getValues("address.complement")) {
        setValue("address.complement", result.complement, { shouldDirty: true });
      }
      setValue("address.city", result.city, { shouldDirty: true, shouldValidate: true });
      setValue("address.state", result.state, { shouldDirty: true, shouldValidate: true });
      setCepHint(null);
      setTimeout(() => {
        setFocus("address.number");
      }, 0);
    } catch {
      setCepHint("Não foi possível consultar o CEP. Preencha manualmente.");
    } finally {
      setCepLoading(false);
    }
  }

  function handleCopyPhoneToWhatsapp() {
    const phone = getValues("phone") ?? "";
    setValue("whatsapp", formatPhoneBr(phone), { shouldDirty: true, shouldValidate: true });
  }

  function handleNoNumberToggle(checked: boolean) {
    setValue("address.number", checked ? "S/N" : "", { shouldDirty: true, shouldValidate: true });
  }

  const submit = handleSubmit((values) =>
    start(async () => {
      setServerError(undefined);
      if (onSuccess) {
        const result = await saveCustomerInline(values, mode === "edit" ? customerId : undefined);
        if (result.error) {
          setServerError(result.error);
          return;
        }
        onSuccess(result);
        return;
      }

      if (mode === "edit" && customerId) {
        const result = await updateCustomer(customerId, values);
        if (result?.error) setServerError(result.error);
        return;
      }

      const result = await createCustomer(values);
      if (result?.error) setServerError(result.error);
    }),
  );

  function handleFormKeyDown(event: React.KeyboardEvent<HTMLFormElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void submit();
      return;
    }

    if (event.key !== "Enter") return;
    const target = event.target as HTMLElement;
    const tag = target.tagName;
    if (tag === "TEXTAREA" || tag === "BUTTON") return;
    if (target instanceof HTMLInputElement && target.type === "submit") return;

    event.preventDefault();
    const form = formRef.current;
    if (!form) return;

    const focusables = Array.from(
      form.querySelectorAll<HTMLElement>(
        "input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])",
      ),
    );
    const currentIndex = focusables.indexOf(target);
    if (currentIndex >= 0 && currentIndex < focusables.length - 1) {
      focusables[currentIndex + 1]?.focus();
    }
  }

  return (
    <form ref={formRef} onSubmit={submit} onKeyDown={handleFormKeyDown} className="space-y-6">
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="text-sm font-medium">
          Tipo
          <select
            {...register("type", {
              onChange: (event) => {
                const nextType = event.target.value as "PERSON" | "COMPANY";
                const currentDoc = getValues("document") ?? "";
                setValue("document", formatDocument(currentDoc, nextType), { shouldDirty: true });
              },
            })}
            className="mt-2 h-10 w-full rounded-lg border bg-white px-3 text-sm"
          >
            <option value="PERSON">Pessoa física</option>
            <option value="COMPANY">Pessoa jurídica</option>
          </select>
        </label>

        <label className="text-sm font-medium">
          Nome / nome fantasia
          <Input className="mt-2" type="text" placeholder="Nome completo ou fantasia" {...register("name")} />
          {errors.name && <span className="mt-1 block text-xs text-red-600">{errors.name.message}</span>}
        </label>

        <label className="text-sm font-medium">
          Razão social
          <Input className="mt-2" type="text" placeholder="Opcional" {...register("legal_name")} />
          {errors.legal_name && <span className="mt-1 block text-xs text-red-600">{errors.legal_name.message}</span>}
        </label>

        <label className="text-sm font-medium">
          {customerType === "COMPANY" ? "CNPJ" : "CPF"}
          <Input
            className="mt-2"
            type="text"
            inputMode="numeric"
            placeholder={customerType === "COMPANY" ? "00.000.000/0000-00" : "000.000.000-00"}
            {...register("document", {
              onChange: (event) => {
                setValue("document", formatDocument(event.target.value, customerType), {
                  shouldDirty: true,
                });
              },
            })}
          />
          {errors.document && <span className="mt-1 block text-xs text-red-600">{errors.document.message}</span>}
        </label>

        <label className="text-sm font-medium">
          Telefone
          <Input
            className="mt-2"
            type="tel"
            inputMode="numeric"
            placeholder="(44) 99999-9999"
            {...register("phone", {
              onChange: (event) => {
                setValue("phone", formatPhoneBr(event.target.value), { shouldDirty: true });
              },
            })}
          />
          {errors.phone && <span className="mt-1 block text-xs text-red-600">{errors.phone.message}</span>}
        </label>

        <div className="text-sm font-medium">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="customer-whatsapp">WhatsApp</label>
            <button
              type="button"
              onClick={handleCopyPhoneToWhatsapp}
              className="text-primary inline-flex items-center gap-1 text-xs font-medium hover:underline"
            >
              <Copy className="h-3 w-3" />
              Copiar telefone para WhatsApp
            </button>
          </div>
          <Input
            id="customer-whatsapp"
            className="mt-2"
            type="tel"
            inputMode="numeric"
            placeholder="(44) 99999-9999"
            {...register("whatsapp", {
              onChange: (event) => {
                setValue("whatsapp", formatPhoneBr(event.target.value), { shouldDirty: true });
              },
            })}
          />
          {errors.whatsapp && <span className="mt-1 block text-xs text-red-600">{errors.whatsapp.message}</span>}
        </div>

        <label className="text-sm font-medium sm:col-span-2">
          E-mail
          <Input className="mt-2" type="email" placeholder="cliente@exemplo.com" {...register("email")} />
          {errors.email && <span className="mt-1 block text-xs text-red-600">{errors.email.message}</span>}
        </label>
      </div>

      <fieldset id="endereco" className="border-border space-y-4 rounded-xl border p-4 sm:p-5">
        <legend className="flex items-center gap-2 px-2 text-sm font-semibold">
          <MapPin className="text-primary h-4 w-4" />
          Endereço (opcional)
        </legend>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">
            <span className="flex items-center justify-between gap-2">
              <span>CEP</span>
              {cepLoading && (
                <span className="text-muted inline-flex items-center gap-1 text-xs">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Consultando…
                </span>
              )}
            </span>
            <Input
              className="mt-2"
              type="text"
              inputMode="numeric"
              placeholder="00000-000"
              {...register("address.zip_code", {
                onChange: (event) => {
                  void handleCepChange(event.target.value);
                },
              })}
            />
            {cepHint && <span className="text-muted mt-1 block text-xs">{cepHint}</span>}
            {errors.address?.zip_code && (
              <span className="mt-1 block text-xs text-red-600">{errors.address.zip_code.message}</span>
            )}
          </label>

          <div className="text-sm font-medium">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="customer-address-number">Número</label>
              <label className="text-muted inline-flex cursor-pointer items-center gap-1.5 text-xs font-normal">
                <input
                  type="checkbox"
                  checked={noNumber}
                  onChange={(event) => handleNoNumberToggle(event.target.checked)}
                  className="accent-primary h-3.5 w-3.5 rounded"
                />
                Sem número
              </label>
            </div>
            <Input
              id="customer-address-number"
              className="mt-2"
              type="text"
              placeholder="123 ou S/N"
              readOnly={noNumber}
              {...register("address.number")}
            />
            {errors.address?.number && (
              <span className="mt-1 block text-xs text-red-600">{errors.address.number.message}</span>
            )}
          </div>

          <label className="text-sm font-medium sm:col-span-2">
            Logradouro
            <Input
              className="mt-2"
              type="text"
              placeholder="Rua, avenida, travessa..."
              {...register("address.street")}
            />
            {errors.address?.street && (
              <span className="mt-1 block text-xs text-red-600">{errors.address.street.message}</span>
            )}
          </label>

          <label className="text-sm font-medium">
            Complemento
            <Input
              className="mt-2"
              type="text"
              placeholder="Apto, sala, bloco..."
              {...register("address.complement")}
            />
            {errors.address?.complement && (
              <span className="mt-1 block text-xs text-red-600">{errors.address.complement.message}</span>
            )}
          </label>

          <label className="text-sm font-medium">
            Bairro
            <Input className="mt-2" type="text" placeholder="Bairro" {...register("address.neighborhood")} />
            {errors.address?.neighborhood && (
              <span className="mt-1 block text-xs text-red-600">{errors.address.neighborhood.message}</span>
            )}
          </label>

          <label className="text-sm font-medium">
            Cidade
            <Input className="mt-2" type="text" placeholder="Cidade" {...register("address.city")} />
            {errors.address?.city && (
              <span className="mt-1 block text-xs text-red-600">{errors.address.city.message}</span>
            )}
          </label>

          <label className="text-sm font-medium">
            UF
            <select
              {...register("address.state")}
              className="mt-2 h-10 w-full rounded-lg border bg-white px-3 text-sm"
            >
              <option value="">Selecione</option>
              {UF_LIST.map((uf) => (
                <option key={uf} value={uf}>
                  {uf}
                </option>
              ))}
            </select>
            {errors.address?.state && (
              <span className="mt-1 block text-xs text-red-600">{errors.address.state.message}</span>
            )}
          </label>
        </div>
      </fieldset>

      <label className="block text-sm font-medium">
        Observações
        <textarea
          {...register("notes")}
          className="mt-2 min-h-24 w-full rounded-lg border bg-white p-3 text-sm outline-none focus:border-primary"
        />
        {errors.notes && <span className="mt-1 block text-xs text-red-600">{errors.notes.message}</span>}
      </label>

      {serverError && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{serverError}</p>}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel} disabled={pending}>
            Cancelar
          </Button>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : mode === "edit" ? "Salvar alterações" : "Salvar cliente"}
        </Button>
      </div>
    </form>
  );
}

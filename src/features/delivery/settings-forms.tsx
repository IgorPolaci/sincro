"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import {
  createCoupon,
  createDeliveryZone,
  createStoreClosure,
  deleteCoupon,
  deleteDeliveryZone,
  updateCoupon,
  updateDeliverySettings,
  updateDeliveryZone,
  updateOpeningHours,
} from "./settings-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils";

type Settings = {
  store_name: string;
  minimum_order: number | string;
  whatsapp: string | null;
  opening_hours: string | null;
  is_open: boolean;
  delivery_enabled: boolean;
  pickup_enabled: boolean;
  local_enabled: boolean;
};
type OpeningHour = {
  day_of_week: number;
  opening_time: string | null;
  closing_time: string | null;
  closed_all_day: boolean;
};
const initial = {};
export function StoreSettingsForm({ settings }: { settings: Settings }) {
  const [state, action, pending] = useActionState(updateDeliverySettings, initial);
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="storeName" label="Nome da loja" defaultValue={settings.store_name} />
        <Field
          name="minimumOrder"
          label="Pedido mínimo"
          type="number"
          step="0.01"
          defaultValue={settings.minimum_order}
        />
        <Field name="whatsapp" label="WhatsApp" defaultValue={settings.whatsapp ?? ""} />
        <Field name="openingHours" label="Texto auxiliar de horário" defaultValue={settings.opening_hours ?? ""} />
      </div>
      <div className="flex flex-wrap gap-5">
        {[
          ["isOpen", "Aceitando pedidos", settings.is_open],
          ["deliveryEnabled", "Entrega", settings.delivery_enabled],
          ["pickupEnabled", "Retirada", settings.pickup_enabled],
          ["localEnabled", "No local", settings.local_enabled],
        ].map(([name, label, checked]) => (
          <label key={String(name)} className="flex items-center gap-2 text-sm font-medium">
            <input name={String(name)} type="checkbox" defaultChecked={Boolean(checked)} />
            {String(label)}
          </label>
        ))}
      </div>
      <Feedback state={state} />
      <Button disabled={pending}>{pending ? "Salvando…" : "Salvar loja"}</Button>
    </form>
  );
}
export function ZoneForm() {
  const [state, action, pending] = useActionState(createDeliveryZone, initial);
  return (
    <form action={action} className="space-y-3">
      <Field name="name" label="Nome da área" />
      <Field name="neighborhood" label="Bairro" />
      <div className="grid grid-cols-2 gap-3">
        <Field name="fee" label="Taxa" type="number" step="0.01" defaultValue="0" />
        <Field name="minimumOrder" label="Pedido mínimo" type="number" step="0.01" defaultValue="0" />
      </div>
      <Feedback state={state} />
      <Button disabled={pending}>{pending ? "Criando…" : "Adicionar área"}</Button>
    </form>
  );
}
export function CouponForm() {
  const [state, action, pending] = useActionState(createCoupon, initial);
  return (
    <form action={action} className="space-y-3">
      <Field name="code" label="Código" />
      <label className="block text-sm font-medium">
        Tipo
        <select name="discountType" className="mt-2 h-10 w-full rounded-lg border bg-white px-3">
          <option value="PERCENT">Percentual</option>
          <option value="FIXED">Valor fixo</option>
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <Field name="discountValue" label="Desconto" type="number" step="0.01" />
        <Field name="minimumOrder" label="Pedido mínimo" type="number" step="0.01" defaultValue="0" />
      </div>
      <Field name="usageLimit" label="Limite de usos" type="number" />
      <Feedback state={state} />
      <Button disabled={pending}>{pending ? "Criando…" : "Criar cupom"}</Button>
    </form>
  );
}
const dayNames = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
export function OpeningHoursForm({ hours }: { hours: OpeningHour[] }) {
  const [state, action, pending] = useActionState(updateOpeningHours, initial);
  return (
    <form action={action} className="space-y-3">
      {dayNames.map((label, day) => {
        const value = hours.find((item) => item.day_of_week === day);
        return (
          <div
            key={label}
            className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_120px_120px_auto] sm:items-center"
          >
            <strong className="text-sm">{label}</strong>
            <Input name={`day${day}Open`} type="time" defaultValue={value?.opening_time?.slice(0, 5) ?? "09:00"} />
            <Input name={`day${day}Close`} type="time" defaultValue={value?.closing_time?.slice(0, 5) ?? "18:00"} />
            <label className="flex items-center gap-2 text-xs">
              <input name={`day${day}Closed`} type="checkbox" defaultChecked={value?.closed_all_day ?? false} />
              Fechado
            </label>
          </div>
        );
      })}
      <Feedback state={state} />
      <Button disabled={pending}>{pending ? "Salvando…" : "Salvar horários"}</Button>
    </form>
  );
}
export function StoreClosureForm() {
  const [state, action, pending] = useActionState(createStoreClosure, initial);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[180px_1fr_auto] sm:items-end">
      <Field name="closureDate" label="Data" type="date" />
      <Field name="reason" label="Motivo" />
      <Button disabled={pending}>{pending ? "Salvando…" : "Adicionar fechamento"}</Button>
      <div className="sm:col-span-3">
        <Feedback state={state} />
      </div>
    </form>
  );
}
function Field(props: { name: string; label: string; type?: string; step?: string; defaultValue?: string | number }) {
  return (
    <label className="block text-sm font-medium">
      {props.label}
      <Input
        className="mt-2"
        required={!["whatsapp", "openingHours", "usageLimit", "reason"].includes(props.name)}
        {...props}
      />
    </label>
  );
}
function Feedback({ state }: { state: { error?: string; success?: string } }) {
  return (
    <>
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      {state.success && <p className="text-sm text-emerald-600">{state.success}</p>}
    </>
  );
}

export type DeliveryZoneRow = {
  id: string;
  name: string;
  neighborhood: string;
  fee: number | string;
  minimum_order: number | string;
  active: boolean;
};

export function DeliveryZonesList({ zones }: { zones: DeliveryZoneRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<DeliveryZoneRow | null>(null);
  const [deleting, setDeleting] = useState<DeliveryZoneRow | null>(null);
  const [feedback, setFeedback] = useState<{ error?: string; success?: string }>({});

  function submitEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    const fd = new FormData(e.currentTarget);
    setFeedback({});
    startTransition(async () => {
      const res = await updateDeliveryZone({
        zoneId: editing.id,
        name: fd.get("name"),
        neighborhood: fd.get("neighborhood"),
        fee: fd.get("fee"),
        minimumOrder: fd.get("minimumOrder"),
        active: fd.get("active") === "on",
      });
      if (res.error) {
        setFeedback({ error: res.error });
        return;
      }
      setEditing(null);
      setFeedback({ success: res.success });
      router.refresh();
    });
  }

  function submitDelete() {
    if (!deleting) return;
    setFeedback({});
    startTransition(async () => {
      const res = await deleteDeliveryZone(deleting.id);
      if (res.error) {
        setFeedback({ error: res.error });
        return;
      }
      setDeleting(null);
      setFeedback({ success: res.success });
      router.refresh();
    });
  }

  return (
    <div>
      {feedback.error && <p className="mx-5 mt-3 rounded-lg bg-red-50 p-2.5 text-xs text-red-700">{feedback.error}</p>}
      {feedback.success && <p className="mx-5 mt-3 rounded-lg bg-emerald-50 p-2.5 text-xs text-emerald-700">{feedback.success}</p>}
      {zones.length === 0 ? (
        <p className="text-muted px-5 py-4 text-sm">Nenhuma área de entrega cadastrada.</p>
      ) : (
        <div className="divide-y">
          {zones.map((zone) => (
            <div key={zone.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm">
              <div>
                <div className="flex items-center gap-2">
                  <p className="font-medium">{zone.name}</p>
                  {!zone.active && <Badge tone="neutral">Inativa</Badge>}
                </div>
                <p className="text-muted text-xs">
                  {zone.neighborhood} · mínimo {formatCurrency(zone.minimum_order)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <strong>{formatCurrency(zone.fee)}</strong>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-8 px-2 text-xs"
                  onClick={() => {
                    setFeedback({});
                    setEditing(zone);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Editar
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-8 px-2 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
                  onClick={() => {
                    setFeedback({});
                    setDeleting(zone);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Excluir
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={submitEdit} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold">Editar área de entrega</h3>
            <Field name="name" label="Nome da área" defaultValue={editing.name} />
            <Field name="neighborhood" label="Bairro" defaultValue={editing.neighborhood} />
            <div className="grid grid-cols-2 gap-3">
              <Field name="fee" label="Taxa" type="number" step="0.01" defaultValue={editing.fee} />
              <Field name="minimumOrder" label="Pedido mínimo" type="number" step="0.01" defaultValue={editing.minimum_order} />
            </div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input name="active" type="checkbox" defaultChecked={editing.active} className="h-4 w-4" />
              <span>Área ativa</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setEditing(null)} disabled={pending}>
                Cancelar
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Salvando…" : "Salvar área"}
              </Button>
            </div>
          </form>
        </div>
      )}

      {deleting && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold">Excluir área de entrega</h3>
            <p className="text-sm text-slate-600">
              Confirma a exclusão da área <strong>{deleting.name}</strong> ({deleting.neighborhood})? Ela será removida
              das opções de entrega mantendo pedidos anteriores intactos.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setDeleting(null)} disabled={pending}>
                Cancelar
              </Button>
              <Button type="button" variant="danger" onClick={submitDelete} disabled={pending}>
                {pending ? "Excluindo…" : "Confirmar exclusão"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export type CouponRow = {
  id: string;
  code: string;
  discount_type: "PERCENT" | "FIXED";
  discount_value: number | string;
  minimum_order: number | string;
  maximum_discount?: number | string | null;
  usage_count: number;
  usage_limit: number | null;
  starts_at?: string | null;
  ends_at?: string | null;
  active: boolean;
};

function toDatetimeLocal(value?: string | null): string {
  if (!value) return "";
  return value.slice(0, 16);
}

export function CouponsList({ coupons }: { coupons: CouponRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<CouponRow | null>(null);
  const [deleting, setDeleting] = useState<CouponRow | null>(null);
  const [feedback, setFeedback] = useState<{ error?: string; success?: string }>({});

  function submitEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    const fd = new FormData(e.currentTarget);
    setFeedback({});
    startTransition(async () => {
      const res = await updateCoupon({
        couponId: editing.id,
        code: fd.get("code"),
        discountType: fd.get("discountType"),
        discountValue: fd.get("discountValue"),
        minimumOrder: fd.get("minimumOrder"),
        maximumDiscount: fd.get("maximumDiscount"),
        usageLimit: fd.get("usageLimit"),
        startsAt: fd.get("startsAt"),
        endsAt: fd.get("endsAt"),
        active: fd.get("active") === "on",
      });
      if (res.error) {
        setFeedback({ error: res.error });
        return;
      }
      setEditing(null);
      setFeedback({ success: res.success });
      router.refresh();
    });
  }

  function submitDelete() {
    if (!deleting) return;
    setFeedback({});
    startTransition(async () => {
      const res = await deleteCoupon(deleting.id);
      if (res.error) {
        setFeedback({ error: res.error });
        return;
      }
      setDeleting(null);
      setFeedback({ success: res.success });
      router.refresh();
    });
  }

  return (
    <div>
      {feedback.error && <p className="mx-5 mt-3 rounded-lg bg-red-50 p-2.5 text-xs text-red-700">{feedback.error}</p>}
      {feedback.success && <p className="mx-5 mt-3 rounded-lg bg-emerald-50 p-2.5 text-xs text-emerald-700">{feedback.success}</p>}
      {coupons.length === 0 ? (
        <p className="text-muted px-5 py-4 text-sm">Nenhum cupom cadastrado.</p>
      ) : (
        <div className="divide-y">
          {coupons.map((coupon) => (
            <div key={coupon.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm">
              <div>
                <div className="flex items-center gap-2">
                  <p className="font-medium">{coupon.code}</p>
                  {!coupon.active && <Badge tone="neutral">Inativo</Badge>}
                </div>
                <p className="text-muted text-xs">
                  Mínimo {formatCurrency(coupon.minimum_order)} · {coupon.usage_count}/{coupon.usage_limit ?? "∞"} usos
                </p>
              </div>
              <div className="flex items-center gap-2">
                <strong>
                  {coupon.discount_type === "PERCENT"
                    ? `${coupon.discount_value}%`
                    : formatCurrency(coupon.discount_value)}
                </strong>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-8 px-2 text-xs"
                  onClick={() => {
                    setFeedback({});
                    setEditing(coupon);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Editar
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-8 px-2 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
                  onClick={() => {
                    setFeedback({});
                    setDeleting(coupon);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Excluir
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={submitEdit} className="max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold">Editar cupom</h3>
            <p className="text-muted text-xs">Utilizações já registradas: {editing.usage_count}</p>
            <Field name="code" label="Código" defaultValue={editing.code} />
            <label className="block text-sm font-medium">
              Tipo
              <select
                name="discountType"
                defaultValue={editing.discount_type}
                className="mt-2 h-10 w-full rounded-lg border bg-white px-3"
              >
                <option value="PERCENT">Percentual</option>
                <option value="FIXED">Valor fixo</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <Field name="discountValue" label="Desconto" type="number" step="0.01" defaultValue={editing.discount_value} />
              <Field name="minimumOrder" label="Pedido mínimo" type="number" step="0.01" defaultValue={editing.minimum_order} />
              <label className="block text-sm font-medium">
                Teto de desconto (opcional)
                <Input
                  name="maximumDiscount"
                  type="number"
                  step="0.01"
                  defaultValue={editing.maximum_discount ?? ""}
                  className="mt-2"
                />
              </label>
              <label className="block text-sm font-medium">
                Limite de usos
                <Input
                  name="usageLimit"
                  type="number"
                  defaultValue={editing.usage_limit ?? ""}
                  className="mt-2"
                />
              </label>
              <label className="block text-sm font-medium">
                Início (opcional)
                <Input
                  name="startsAt"
                  type="datetime-local"
                  defaultValue={toDatetimeLocal(editing.starts_at)}
                  className="mt-2"
                />
              </label>
              <label className="block text-sm font-medium">
                Fim (opcional)
                <Input
                  name="endsAt"
                  type="datetime-local"
                  defaultValue={toDatetimeLocal(editing.ends_at)}
                  className="mt-2"
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input name="active" type="checkbox" defaultChecked={editing.active} className="h-4 w-4" />
              <span>Cupom ativo</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setEditing(null)} disabled={pending}>
                Cancelar
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Salvando…" : "Salvar cupom"}
              </Button>
            </div>
          </form>
        </div>
      )}

      {deleting && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold">Excluir cupom</h3>
            <p className="text-sm text-slate-600">
              Confirma a exclusão do cupom <strong>{deleting.code}</strong> ({deleting.usage_count} uso(s) anterior(es))?
              Ele deixará de ser aceito em novos pedidos preservando os descontos históricos.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setDeleting(null)} disabled={pending}>
                Cancelar
              </Button>
              <Button type="button" variant="danger" onClick={submitDelete} disabled={pending}>
                {pending ? "Excluindo…" : "Confirmar exclusão"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

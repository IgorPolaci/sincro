"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { updateServiceOrderDetails } from "./actions";
import { SP_TIMEZONE } from "./dashboard-utils";

export type EntryDetailsInitialValues = {
  equipmentName: string;
  brandName: string | null;
  modelName: string | null;
  reportedDefect: string;
  visibleDamage: string | null;
  accessories: string | null;
  serialNumber: string | null;
  imei: string | null;
  color: string | null;
  voltage: string | null;
  invoiceNumber: string | null;
  generalNotes: string | null;
  assignedTechnicianId: string | null;
  estimatedDeliveryAt: string | null;
  isWarranty: boolean;
};

type ServiceOrderEntryDetailsFormProps = {
  serviceOrderId: string;
  technicians: ReadonlyArray<{ id: string; name: string }>;
  initialValues: EntryDetailsInitialValues;
};

function toLocalDateTimeInputSP(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: SP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  const hour = map.hour === "24" ? "00" : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}`;
}

const INPUT_CLASS =
  "border-border bg-surface text-foreground focus:border-primary h-10 w-full rounded-lg border px-3 text-sm outline-none";
const TEXTAREA_CLASS =
  "border-border bg-surface text-foreground focus:border-primary w-full rounded-lg border px-3 py-2 text-sm outline-none";
const LABEL_CLASS = "text-muted block text-xs font-semibold tracking-wide uppercase";

export function ServiceOrderEntryDetailsForm({
  serviceOrderId,
  technicians,
  initialValues,
}: ServiceOrderEntryDetailsFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [equipmentName, setEquipmentName] = useState(initialValues.equipmentName);
  const [brandName, setBrandName] = useState(initialValues.brandName ?? "");
  const [modelName, setModelName] = useState(initialValues.modelName ?? "");
  const [reportedDefect, setReportedDefect] = useState(initialValues.reportedDefect);
  const [visibleDamage, setVisibleDamage] = useState(initialValues.visibleDamage ?? "");
  const [accessories, setAccessories] = useState(initialValues.accessories ?? "");
  const [serialNumber, setSerialNumber] = useState(initialValues.serialNumber ?? "");
  const [imei, setImei] = useState(initialValues.imei ?? "");
  const [color, setColor] = useState(initialValues.color ?? "");
  const [voltage, setVoltage] = useState(initialValues.voltage ?? "");
  const [invoiceNumber, setInvoiceNumber] = useState(initialValues.invoiceNumber ?? "");
  const [generalNotes, setGeneralNotes] = useState(initialValues.generalNotes ?? "");
  const [assignedTechnicianId, setAssignedTechnicianId] = useState(
    initialValues.assignedTechnicianId ?? "",
  );
  const [estimatedDeliveryAt, setEstimatedDeliveryAt] = useState(() =>
    toLocalDateTimeInputSP(initialValues.estimatedDeliveryAt),
  );
  const [isWarranty, setIsWarranty] = useState(initialValues.isWarranty);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    setError(null);

    startTransition(async () => {
      const result = await updateServiceOrderDetails({
        serviceOrderId,
        equipmentName,
        brandName,
        modelName,
        reportedDefect,
        visibleDamage,
        accessories,
        serialNumber,
        imei,
        color,
        voltage,
        invoiceNumber,
        generalNotes,
        assignedTechnicianId,
        estimatedDeliveryAt,
        isWarranty,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      setFeedback("Dados da O.S. salvos.");
      router.refresh();
    });
  };

  return (
    <form onSubmit={handleSubmit} className="mt-5 space-y-4 border-t border-border pt-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label className="space-y-1.5">
          <span className={LABEL_CLASS}>Equipamento *</span>
          <input
            type="text"
            required
            minLength={2}
            maxLength={120}
            value={equipmentName}
            onChange={(e) => setEquipmentName(e.target.value)}
            className={INPUT_CLASS}
          />
        </label>

        <label className="space-y-1.5">
          <span className={LABEL_CLASS}>Marca</span>
          <input
            type="text"
            maxLength={100}
            value={brandName}
            onChange={(e) => setBrandName(e.target.value)}
            className={INPUT_CLASS}
          />
        </label>

        <label className="space-y-1.5">
          <span className={LABEL_CLASS}>Modelo</span>
          <input
            type="text"
            maxLength={100}
            value={modelName}
            onChange={(e) => setModelName(e.target.value)}
            className={INPUT_CLASS}
          />
        </label>

        <label className="space-y-1.5 sm:col-span-2 lg:col-span-3">
          <span className={LABEL_CLASS}>Defeito relatado *</span>
          <textarea
            rows={2}
            required
            minLength={5}
            maxLength={2000}
            value={reportedDefect}
            onChange={(e) => setReportedDefect(e.target.value)}
            className={TEXTAREA_CLASS}
          />
        </label>

        <label className="space-y-1.5">
          <span className={LABEL_CLASS}>Avarias visíveis</span>
          <textarea
            rows={2}
            maxLength={2000}
            value={visibleDamage}
            onChange={(e) => setVisibleDamage(e.target.value)}
            className={TEXTAREA_CLASS}
          />
        </label>

        <label className="space-y-1.5">
          <span className={LABEL_CLASS}>Acessórios</span>
          <textarea
            rows={2}
            maxLength={500}
            value={accessories}
            onChange={(e) => setAccessories(e.target.value)}
            className={TEXTAREA_CLASS}
          />
        </label>

        <label className="space-y-1.5">
          <span className={LABEL_CLASS}>Nota fiscal</span>
          <input
            type="text"
            maxLength={60}
            value={invoiceNumber}
            onChange={(e) => setInvoiceNumber(e.target.value)}
            className={INPUT_CLASS}
          />
        </label>

        <label className="space-y-1.5">
          <span className={LABEL_CLASS}>Série</span>
          <input
            type="text"
            maxLength={100}
            value={serialNumber}
            onChange={(e) => setSerialNumber(e.target.value)}
            className={INPUT_CLASS}
          />
        </label>

        <label className="space-y-1.5">
          <span className={LABEL_CLASS}>IMEI</span>
          <input
            type="text"
            maxLength={30}
            value={imei}
            onChange={(e) => setImei(e.target.value)}
            className={INPUT_CLASS}
          />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1.5">
            <span className={LABEL_CLASS}>Cor</span>
            <input
              type="text"
              maxLength={50}
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className={INPUT_CLASS}
            />
          </label>
          <label className="space-y-1.5">
            <span className={LABEL_CLASS}>Voltagem</span>
            <input
              type="text"
              maxLength={30}
              value={voltage}
              onChange={(e) => setVoltage(e.target.value)}
              className={INPUT_CLASS}
            />
          </label>
        </div>

        <label className="space-y-1.5">
          <span className={LABEL_CLASS}>Técnico responsável</span>
          <select
            value={assignedTechnicianId}
            onChange={(e) => setAssignedTechnicianId(e.target.value)}
            className={INPUT_CLASS}
          >
            <option value="">Sem técnico</option>
            {technicians.map((tech) => (
              <option key={tech.id} value={tech.id}>
                {tech.name}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1.5">
          <span className={LABEL_CLASS}>Previsão de entrega</span>
          <input
            type="datetime-local"
            value={estimatedDeliveryAt}
            onChange={(e) => setEstimatedDeliveryAt(e.target.value)}
            className={INPUT_CLASS}
          />
        </label>

        <div className="flex items-end pb-2">
          <label className="text-foreground inline-flex cursor-pointer items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={isWarranty}
              onChange={(e) => setIsWarranty(e.target.checked)}
              className="border-border h-4 w-4 rounded"
            />
            <span>Atendimento em garantia</span>
          </label>
        </div>

        <label className="space-y-1.5 sm:col-span-2 lg:col-span-3">
          <span className={LABEL_CLASS}>Observações gerais</span>
          <textarea
            rows={2}
            maxLength={3000}
            value={generalNotes}
            onChange={(e) => setGeneralNotes(e.target.value)}
            className={TEXTAREA_CLASS}
          />
        </label>
      </div>

      {error && <p className="text-xs font-medium text-red-400">{error}</p>}
      {feedback && (
        <p className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
          <Check className="h-3.5 w-3.5" />
          {feedback}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="submit" disabled={isPending}>
          <Save className="mr-1.5 h-4 w-4" />
          {isPending ? "Salvando..." : "Salvar alterações"}
        </Button>
      </div>
    </form>
  );
}

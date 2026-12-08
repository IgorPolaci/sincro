"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import { CustomerForm } from "@/features/customers/customer-form";
import type { InlineCustomerResult } from "@/features/customers/actions";
import type { CustomerInput } from "@/lib/validations/customer";

export function CustomerQuickDrawer({
  open,
  mode,
  customerId,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  mode: "create" | "edit";
  customerId?: string;
  initial?: Partial<CustomerInput>;
  onClose: () => void;
  onSaved: (result: InlineCustomerResult) => void;
}) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <button
        type="button"
        aria-label="Fechar gaveta"
        onClick={onClose}
        className="flex-1 cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === "edit" ? "Completar cadastro do cliente" : "Novo cliente rápido"}
        className="bg-card border-border flex h-full w-full max-w-xl flex-col border-l shadow-2xl"
      >
        <div className="border-border flex items-center justify-between border-b px-5 py-4">
          <div>
            <h2 className="text-foreground text-base font-bold">
              {mode === "edit" ? "Completar dados do cliente" : "Novo cliente rápido"}
            </h2>
            <p className="text-muted text-xs">
              {mode === "edit"
                ? "Atualize endereço e dados sem perder o rascunho do recibo."
                : "Cadastre e selecione automaticamente neste recibo."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="text-muted hover:text-foreground rounded-lg p-1.5"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          <CustomerForm
            key={`${mode}-${customerId ?? "new"}`}
            mode={mode}
            customerId={customerId}
            initial={initial}
            onSuccess={(result) => {
              onSaved(result);
              onClose();
            }}
            onCancel={onClose}
          />
        </div>
      </div>
    </div>
  );
}

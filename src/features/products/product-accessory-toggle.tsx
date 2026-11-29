"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { updateProductAccessoryClassification } from "./actions";

export function ProductAccessoryToggle({
  productId,
  initialIsAccessory,
  compact = false,
}: {
  productId: string;
  initialIsAccessory: boolean;
  compact?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [isAccessory, setIsAccessory] = useState(initialIsAccessory);
  const [error, setError] = useState<string>();

  function toggle() {
    const nextValue = !isAccessory;
    setError(undefined);
    startTransition(async () => {
      const result = await updateProductAccessoryClassification({
        productId,
        isAccessory: nextValue,
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      setIsAccessory(nextValue);
      router.refresh();
    });
  }

  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      <Badge tone={isAccessory ? "success" : "neutral"}>{isAccessory ? "Acessório" : "Produto padrão"}</Badge>
      <Button
        type="button"
        variant="secondary"
        className={compact ? "h-7 px-2.5 text-xs" : "h-8 px-3 text-xs"}
        disabled={pending}
        onClick={toggle}
      >
        {pending ? "Salvando…" : isAccessory ? "Desmarcar acessório" : "Classificar como acessório"}
      </Button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </div>
  );
}

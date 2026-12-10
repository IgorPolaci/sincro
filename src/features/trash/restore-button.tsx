"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { restoreEntity } from "./actions";

export function RestoreTrashButton({
  entity,
  id,
}: {
  entity: "customers" | "products" | "suppliers" | "product_categories" | "delivery_zones" | "coupons";
  id: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();

  function handleRestore() {
    setError(undefined);
    const fd = new FormData();
    fd.set("entity", entity);
    fd.set("id", id);
    startTransition(async () => {
      const res = await restoreEntity(fd);
      if (res && "error" in res && res.error) {
        setError(res.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="text-right">
      <Button type="button" variant="secondary" disabled={pending} onClick={handleRestore}>
        <RotateCcw className="h-4 w-4" />
        {pending ? "Restaurando…" : "Restaurar"}
      </Button>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

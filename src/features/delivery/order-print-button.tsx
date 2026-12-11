"use client";

import { useState, useTransition } from "react";
import { Printer } from "lucide-react";
import { registerOrderPrint } from "./order-print-action";
import styles from "./order-receipt.module.css";

export function OrderPrintButton({ orderId, width }: { orderId: string; width: 58 | 80 }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();

  function print() {
    setError(undefined);
    startTransition(async () => {
      try {
        const result = await registerOrderPrint({ orderId, width });
        if (result.error) {
          setError(result.error);
          return;
        }
        const logo = document.querySelector<HTMLImageElement>("#online-order-receipt img");
        if (logo) await logo.decode().catch(() => undefined);
        window.print();
      } catch {
        setError("Não foi possível abrir a impressão. Tente novamente.");
      }
    });
  }

  return (
    <div>
      <button type="button" className={styles.printButton} onClick={print} disabled={pending}>
        <Printer size={17} aria-hidden="true" /> {pending ? "Preparando…" : "Imprimir recibo"}
      </button>
      {error && <p role="alert" className={styles.error}>{error}</p>}
    </div>
  );
}

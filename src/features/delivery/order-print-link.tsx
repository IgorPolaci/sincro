import Link from "next/link";
import { Printer } from "lucide-react";

export function OrderPrintLink({ orderId, number, compact = false }: {
  orderId: string; number: string; compact?: boolean;
}) {
  return (
    <Link
      href={`/pedidos/${encodeURIComponent(orderId)}/imprimir`}
      target="_blank"
      rel="noopener"
      prefetch={false}
      aria-label={`Imprimir recibo do pedido ${number}`}
      title="Imprimir recibo"
      className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border bg-white px-2.5 text-xs font-semibold hover:bg-slate-100"
    >
      <Printer className="size-4" aria-hidden="true" />
      {!compact && "Imprimir recibo"}
    </Link>
  );
}

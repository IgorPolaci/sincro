import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import { fetchReceiptById } from "@/features/receipts/queries";
import { ReceiptPrintToolbar } from "@/features/receipts/receipt-print-toolbar";
import { ReceiptSheet } from "@/features/receipts/receipt-sheet";

export const dynamic = "force-dynamic";

export default async function PrintReceiptPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ format?: string; vias?: string; autoprint?: string }>;
}) {
  await requireAccess("receipt.view");
  const [{ id }, query, { current }, supabase] = await Promise.all([
    params,
    searchParams,
    getBusinessUnitContext(),
    createClient(),
  ]);

  if (!current || current.type !== "TECHNICAL_ASSISTANCE") notFound();

  const receipt = await fetchReceiptById(id, current.id);
  if (!receipt) notFound();

  await supabase.rpc("register_receipt_print", { p_id: id });

  const format = query.format === "thermal80" ? "THERMAL_80" : "A4";
  const twoCopies = format === "A4" && query.vias === "2";
  const autoprint = query.autoprint === "1";

  return (
    <div className="print-document">
      <ReceiptPrintToolbar
        receiptId={receipt.id}
        receiptNumber={receipt.number}
        format={format}
        twoCopies={twoCopies}
        autoprint={autoprint}
      />
      <ReceiptSheet receipt={receipt} format={format} twoCopies={twoCopies} />
    </div>
  );
}

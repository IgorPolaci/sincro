import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { QuoteConversionForm, QuoteStatusForm } from "@/features/quotes/quote-actions-forms";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
import { requireAccess } from "@/lib/access";
import { formatCurrency, formatDate } from "@/lib/utils";

type Item = { id: string; description: string; quantity: number | string; unit_price: number | string; total: number | string };

export default async function QuoteDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAccess("quote.view");
  const { id } = await params;
  const [supabase, { current }] = await Promise.all([createClient(), getBusinessUnitContext()]);
  const unitId = current?.id ?? "00000000-0000-0000-0000-000000000000";
  const { data: quote } = await supabase
    .from("quotes")
    .select("*,customers(name)")
    .eq("id", id)
    .eq("business_unit_id", unitId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!quote) notFound();
  const { data: items } = await supabase
    .from("quote_items")
    .select("id,description,quantity,unit_price,total")
    .eq("quote_id", id);
  const mutable = ["DRAFT", "SENT"].includes(quote.status);
  const convertible = ["SENT", "APPROVED"].includes(quote.status);

  return (
    <>
      <PageHeader
        title={`Orçamento ${quote.number}`}
        description={`${quote.customers?.name ?? "Cliente"} · criado em ${formatDate(quote.created_at)}`}
        action={<Badge>{quote.status}</Badge>}
      />
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <Card>
          <div className="border-b px-5 py-4">
            <h2 className="font-semibold">Itens</h2>
          </div>
          <div className="divide-y">
            {((items ?? []) as Item[]).map((item) => (
              <div key={item.id} className="grid gap-2 px-5 py-4 text-sm sm:grid-cols-[1fr_100px_120px]">
                <div>
                  <p className="font-medium">{item.description}</p>
                  <p className="text-xs text-muted">{formatCurrency(item.unit_price)} por unidade</p>
                </div>
                <span>{Number(item.quantity)} un.</span>
                <strong className="text-right">{formatCurrency(item.total)}</strong>
              </div>
            ))}
          </div>
        </Card>
        <aside className="space-y-5">
          <Card className="p-5">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt>Subtotal</dt>
                <dd>{formatCurrency(quote.subtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Desconto</dt>
                <dd>- {formatCurrency(quote.discount)}</dd>
              </div>
              <div className="flex justify-between border-t pt-3 text-lg font-bold">
                <dt>Total</dt>
                <dd>{formatCurrency(quote.total)}</dd>
              </div>
            </dl>
          </Card>
          {mutable && (
            <Card className="p-5">
              <h2 className="mb-4 font-semibold">Status</h2>
              <QuoteStatusForm quoteId={id} status={quote.status} />
            </Card>
          )}
          {convertible && (
            <Card className="p-5">
              <h2 className="mb-4 font-semibold">Faturar</h2>
              <QuoteConversionForm quoteId={id} total={quote.total} />
            </Card>
          )}
        </aside>
      </div>
    </>
  );
}

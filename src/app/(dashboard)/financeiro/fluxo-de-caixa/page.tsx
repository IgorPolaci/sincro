import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/access";

export default async function CashFlowPage(): Promise<never> {
  await requireAccess(["finance.view", "cash.view"]);
  notFound();
}

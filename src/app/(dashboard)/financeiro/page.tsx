import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/access";

export default async function FinancePage(): Promise<never> {
  await requireAccess("finance.view");
  notFound();
}

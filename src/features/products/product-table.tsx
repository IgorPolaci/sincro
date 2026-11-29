"use client";

import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/tables/data-table";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils";
import { ProductAccessoryToggle } from "./product-accessory-toggle";

export type ProductRow = {
  id: string;
  sku: string;
  name: string;
  sale_price: number | string;
  unit: string;
  active: boolean;
  is_accessory?: boolean;
  inventory: { quantity: number | string }[] | null;
};

const columns: ColumnDef<ProductRow, unknown>[] = [
  { accessorKey: "sku", header: "SKU" },
  {
    accessorKey: "name",
    header: "Produto",
    cell: ({ row }) => (
      <Link href={`/produtos/${row.original.id}`} className="font-semibold hover:text-primary">
        {row.original.name}
      </Link>
    ),
  },
  {
    id: "classification",
    header: "Classificação",
    cell: ({ row }) => (
      <ProductAccessoryToggle
        productId={row.original.id}
        initialIsAccessory={Boolean(row.original.is_accessory)}
        compact
      />
    ),
  },
  {
    id: "stock",
    header: "Estoque",
    cell: ({ row }) => `${row.original.inventory?.[0]?.quantity ?? 0} ${row.original.unit}`,
  },
  {
    accessorKey: "sale_price",
    header: "Preço",
    cell: ({ getValue }) => formatCurrency(getValue() as number),
  },
  {
    accessorKey: "active",
    header: "Status",
    cell: ({ getValue }) => <Badge tone={getValue() ? "success" : "neutral"}>{getValue() ? "Ativo" : "Inativo"}</Badge>,
  },
];

export function ProductTable({ data }: { data: ProductRow[] }) {
  return <DataTable columns={columns} data={data} />;
}

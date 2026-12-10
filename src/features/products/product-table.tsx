"use client";

import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Pencil } from "lucide-react";
import { DataTable } from "@/components/tables/data-table";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils";
import { ProductAccessoryToggle } from "./product-accessory-toggle";
import { ProductDeleteButton } from "./product-delete-dialog";

export type ProductRow = {
  id: string;
  sku: string;
  name: string;
  sale_price: number | string;
  unit: string;
  active: boolean;
  is_accessory?: boolean;
  is_variation_parent?: boolean;
  parent_product_id?: string | null;
  edit_href?: string;
  derived_stock?: number;
  can_delete?: boolean;
  can_edit?: boolean;
  inventory: { quantity: number | string }[] | null;
};

const columns: ColumnDef<ProductRow, unknown>[] = [
  { accessorKey: "sku", header: "SKU" },
  {
    accessorKey: "name",
    header: "Produto",
    cell: ({ row }) => (
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/produtos/${row.original.id}`} className="font-semibold hover:text-primary">
          {row.original.name}
        </Link>
        {row.original.is_variation_parent && <Badge tone="neutral">Com variações</Badge>}
        {row.original.parent_product_id && <Badge tone="neutral">Variação</Badge>}
      </div>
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
    cell: ({ row }) => {
      const qty = row.original.is_variation_parent
        ? (row.original.derived_stock ?? 0)
        : (row.original.inventory?.[0]?.quantity ?? 0);
      return `${qty} ${row.original.unit}`;
    },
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
  {
    id: "actions",
    header: "Ações",
    cell: ({ row }) => (
      <div className="flex items-center justify-end gap-1">
        {row.original.can_edit !== false && (
          <Link
            href={row.original.edit_href ?? `/produtos/${row.original.id}`}
            className="inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <Pencil className="h-3.5 w-3.5" />
            Editar
          </Link>
        )}
        {row.original.can_delete && !row.original.parent_product_id && (
          <ProductDeleteButton productId={row.original.id} />
        )}
      </div>
    ),
  },
];

export function ProductTable({ data }: { data: ProductRow[] }) {
  return <DataTable columns={columns} data={data} />;
}

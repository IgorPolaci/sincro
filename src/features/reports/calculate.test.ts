import { describe, expect, it } from "vitest";
import {
  buildCounterAccessoriesReport,
  buildTopSellingProductsReport,
  resolveAuthorizedReportScope,
  type ReportCounterSale,
  type ReportCounterSaleItem,
  type ReportOnlineOrder,
  type ReportOnlineOrderItem,
  type ReportProductCatalogItem,
  type ReportReturnMovement,
  type ReportUnit,
} from "./calculate";

const orgA = "11111111-1111-4111-8111-111111111111";
const orgB = "22222222-2222-4222-8222-222222222222";

const unitAssistanceA: ReportUnit = {
  id: "aaaa1111-1111-4111-8111-111111111111",
  organization_id: orgA,
  name: "Assistência Técnica",
  type: "TECHNICAL_ASSISTANCE",
};

const unitStoreB: ReportUnit = {
  id: "bbbb2222-2222-4222-8222-222222222222",
  organization_id: orgA,
  name: "Loja e Delivery",
  type: "STORE_DELIVERY",
};

const unitOtherOrg: ReportUnit = {
  id: "cccc3333-3333-4333-8333-333333333333",
  organization_id: orgB,
  name: "Loja Outra Org",
  type: "STORE_DELIVERY",
};

const products: ReportProductCatalogItem[] = [
  {
    id: "prod-acc-1",
    organization_id: orgA,
    name: "Item Beta", // Nome neutro para garantir que não há dedução por nome
    sku: "ACC-001",
    is_accessory: true,
  },
  {
    id: "prod-std-1",
    organization_id: orgA,
    name: "Cabo Especial Não Classificado", // Nome parecido com acessório, mas is_accessory=false
    sku: "STD-001",
    is_accessory: false,
  },
  {
    id: "prod-deliv-1",
    organization_id: orgA,
    name: "Kit Delivery",
    sku: "DLV-001",
    is_accessory: true,
  },
  {
    id: "prod-other-org",
    organization_id: orgB,
    name: "Acessório Outra Org",
    sku: "ORG2-001",
    is_accessory: true,
  },
];

describe("Relatórios: Acessórios vendidos no balcão e Produtos mais vendidos", () => {
  it("cobre carrinho misto, duas lojas (2 na A + 3 na B = 5 consolidado), venda cancelada e exclusão de delivery no balcão", () => {
    const sales: ReportCounterSale[] = [
      // Venda mista sem cliente na unidade A (Assistência Técnica):
      // 2 un de prod-acc-1 (2 * 50 = 100) + 1 un de prod-std-1 (1 * 100 = 100), subtotal 200, desconto 20 -> total 180
      {
        id: "sale-unit-a-mixed",
        organization_id: orgA,
        business_unit_id: unitAssistanceA.id,
        customer_id: null,
        status: "COMPLETED",
        subtotal: 200,
        discount: 20,
        total: 180,
        created_at: "2026-11-10T14:00:00Z",
      },
      // Venda identificada na unidade B (Loja e Delivery): 3 un de prod-acc-1 (3 * 50 = 150)
      {
        id: "sale-unit-b-identified",
        organization_id: orgA,
        business_unit_id: unitStoreB.id,
        customer_id: "cust-1",
        status: "COMPLETED",
        subtotal: 150,
        discount: 0,
        total: 150,
        created_at: "2026-11-12T16:30:00Z",
      },
      // Venda cancelada na unidade A: 4 un de prod-acc-1 (deve ser excluída)
      {
        id: "sale-unit-a-cancelled",
        organization_id: orgA,
        business_unit_id: unitAssistanceA.id,
        customer_id: null,
        status: "CANCELLED",
        subtotal: 200,
        discount: 0,
        total: 200,
        created_at: "2026-11-13T10:00:00Z",
      },
      // Venda de outra organização (deve ser bloqueada pelo isolamento)
      {
        id: "sale-other-org",
        organization_id: orgB,
        business_unit_id: unitOtherOrg.id,
        customer_id: null,
        status: "COMPLETED",
        subtotal: 500,
        discount: 0,
        total: 500,
        created_at: "2026-11-14T10:00:00Z",
      },
    ];

    const saleItems: ReportCounterSaleItem[] = [
      {
        id: "item-1",
        sale_id: "sale-unit-a-mixed",
        organization_id: orgA,
        product_id: "prod-acc-1",
        product_name: "Item Beta",
        sku: "ACC-001",
        quantity: 2,
        unit_price: 50,
        discount: 0,
        total: 100,
      },
      {
        id: "item-2",
        sale_id: "sale-unit-a-mixed",
        organization_id: orgA,
        product_id: "prod-std-1",
        product_name: "Cabo Especial Não Classificado",
        sku: "STD-001",
        quantity: 1,
        unit_price: 100,
        discount: 0,
        total: 100,
      },
      {
        id: "item-3",
        sale_id: "sale-unit-b-identified",
        organization_id: orgA,
        product_id: "prod-acc-1",
        product_name: "Item Beta",
        sku: "ACC-001",
        quantity: 3,
        unit_price: 50,
        discount: 0,
        total: 150,
      },
      {
        id: "item-4",
        sale_id: "sale-unit-a-cancelled",
        organization_id: orgA,
        product_id: "prod-acc-1",
        product_name: "Item Beta",
        sku: "ACC-001",
        quantity: 4,
        unit_price: 50,
        discount: 0,
        total: 200,
      },
      {
        id: "item-5",
        sale_id: "sale-other-org",
        organization_id: orgB,
        product_id: "prod-other-org",
        product_name: "Acessório Outra Org",
        sku: "ORG2-001",
        quantity: 10,
        unit_price: 50,
        discount: 0,
        total: 500,
      },
    ];

    // Pedido de delivery entregue na unidade B com item classificado como acessório:
    // Deve ficar FORA do relatório de acessórios vendidos no balcão, mas entrar em Produtos mais vendidos da Loja/Delivery.
    const onlineOrders: ReportOnlineOrder[] = [
      {
        id: "order-delivery-1",
        organization_id: orgA,
        business_unit_id: unitStoreB.id,
        status: "DELIVERED",
        subtotal: 80,
        discount: 0,
        delivery_fee: 10,
        total: 90,
        created_at: "2026-11-15T18:00:00Z",
        delivered_at: "2026-11-15T19:00:00Z",
      },
      {
        id: "order-delivery-cancelled",
        organization_id: orgA,
        business_unit_id: unitStoreB.id,
        status: "CANCELLED",
        subtotal: 80,
        discount: 0,
        delivery_fee: 10,
        total: 90,
        created_at: "2026-11-16T18:00:00Z",
      },
    ];

    const onlineOrderItems: ReportOnlineOrderItem[] = [
      {
        id: "oi-1",
        order_id: "order-delivery-1",
        organization_id: orgA,
        product_id: "prod-deliv-1",
        product_name: "Kit Delivery",
        sku: "DLV-001",
        quantity: 4,
        unit_price: 20,
        total: 80,
      },
      {
        id: "oi-2",
        order_id: "order-delivery-cancelled",
        organization_id: orgA,
        product_id: "prod-acc-1",
        product_name: "Item Beta",
        sku: "ACC-001",
        quantity: 7,
        unit_price: 50,
        total: 350,
      },
    ];

    const authorizedUnitIds = [unitAssistanceA.id, unitStoreB.id];

    // 1. Relatório de Acessórios vendidos no balcão (consolidado)
    const counterConsolidated = buildCounterAccessoriesReport({
      sales,
      saleItems,
      products,
      authorizedUnitIds,
      organizationId: orgA,
      from: "2026-11-01",
      to: "2026-11-30",
    });

    expect(counterConsolidated.rows).toHaveLength(1);
    expect(counterConsolidated.rows[0]).toEqual({
      productId: "prod-acc-1",
      productName: "Item Beta",
      sku: "ACC-001",
      netQuantity: 5, // 2 da unidade A + 3 da unidade B (venda cancelada e item de delivery excluídos)
      netAmount: 240, // 90 (100 - 10 de desconto proporcional na venda mista da A) + 150 (venda da B)
    });
    expect(counterConsolidated.totalQuantity).toBe(5);
    expect(counterConsolidated.totalAmount).toBe(240);

    // 2. Relatório de Acessórios vendidos no balcão (filtrado por unidade A e unidade B)
    const counterUnitA = buildCounterAccessoriesReport({
      sales,
      saleItems,
      products,
      authorizedUnitIds,
      scopedUnitIds: [unitAssistanceA.id],
      organizationId: orgA,
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(counterUnitA.totalQuantity).toBe(2);
    expect(counterUnitA.totalAmount).toBe(90);

    const counterUnitB = buildCounterAccessoriesReport({
      sales,
      saleItems,
      products,
      authorizedUnitIds,
      scopedUnitIds: [unitStoreB.id],
      organizationId: orgA,
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(counterUnitB.totalQuantity).toBe(3);
    expect(counterUnitB.totalAmount).toBe(150);

    // 3. Relatório de Produtos mais vendidos (consolidado)
    const topSellingConsolidated = buildTopSellingProductsReport({
      sales,
      saleItems,
      onlineOrders,
      onlineOrderItems,
      products,
      units: [unitAssistanceA, unitStoreB],
      organizationId: orgA,
      from: "2026-11-01",
      to: "2026-11-30",
    });

    expect(topSellingConsolidated.rows.map((r) => r.productId)).toEqual([
      "prod-acc-1", // 5 unidades (2 na A, 3 na B)
      "prod-deliv-1", // 4 unidades (0 na A, 4 na B via delivery)
      "prod-std-1", // 1 unidade (1 na A, 0 na B)
    ]);

    const accRow = topSellingConsolidated.rows[0]!;
    expect(accRow.rank).toBe(1);
    expect(accRow.totalQuantity).toBe(5);
    expect(accRow.technicalAssistanceQuantity).toBe(2);
    expect(accRow.storeDeliveryQuantity).toBe(3);
    expect(accRow.totalAmount).toBe(240);

    // 4. Consulta de uma única unidade em Produtos mais vendidos
    const topSellingUnitA = buildTopSellingProductsReport({
      sales,
      saleItems,
      onlineOrders,
      onlineOrderItems,
      products,
      units: [unitAssistanceA, unitStoreB],
      scopedUnitIds: [unitAssistanceA.id],
      organizationId: orgA,
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(topSellingUnitA.rows.find((r) => r.productId === "prod-acc-1")?.totalQuantity).toBe(2);
    expect(topSellingUnitA.rows.find((r) => r.productId === "prod-deliv-1")).toBeUndefined();
  });

  it("desconta estornos parciais e garante isolamento contra unidades/organizações não autorizadas", () => {
    const sales: ReportCounterSale[] = [
      {
        id: "sale-1",
        organization_id: orgA,
        business_unit_id: unitAssistanceA.id,
        status: "COMPLETED",
        subtotal: 100,
        discount: 0,
        total: 100,
        created_at: "2026-11-10T10:00:00Z",
      },
    ];
    const saleItems: ReportCounterSaleItem[] = [
      {
        sale_id: "sale-1",
        organization_id: orgA,
        product_id: "prod-acc-1",
        quantity: 4,
        unit_price: 25,
        total: 100,
      },
    ];
    const returnMovements: ReportReturnMovement[] = [
      {
        organization_id: orgA,
        business_unit_id: unitAssistanceA.id,
        product_id: "prod-acc-1",
        type: "RETURN",
        quantity: 1,
        reference_type: "SALE",
        reference_id: "sale-1",
      },
      // Movimento simples de estoque (ADJUSTMENT) não deve alterar vendas
      {
        organization_id: orgA,
        business_unit_id: unitAssistanceA.id,
        product_id: "prod-acc-1",
        type: "ADJUSTMENT",
        quantity: 10,
        reference_type: "MANUAL",
        reference_id: "sale-1",
      },
    ];

    const report = buildCounterAccessoriesReport({
      sales,
      saleItems,
      products,
      returnMovements,
      authorizedUnitIds: [unitAssistanceA.id],
      organizationId: orgA,
    });

    expect(report.totalQuantity).toBe(3);
    expect(report.totalAmount).toBe(75);

    // Tentativa de consultar unidade de outra organização via resolveAuthorizedReportScope
    const unauthorizedScope = resolveAuthorizedReportScope({
      scope: unitOtherOrg.id,
      current: unitAssistanceA,
      units: [unitAssistanceA, unitStoreB, unitOtherOrg],
      organizationId: orgA,
    });
    expect(unauthorizedScope.scopedUnitIds).toEqual([]);
  });
});

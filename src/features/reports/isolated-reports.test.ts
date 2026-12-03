import { describe, expect, it } from "vitest";
import {
  attachBillingDates,
  buildReplenishmentRankingReport,
  calculateUnitSales,
  getLocalDateString,
  isDateInPeriod,
  resolveAuthorizedReportScope,
  type ReportCounterSale,
  type ReportCounterSaleItem,
  type ReportOnlineOrder,
  type ReportOnlineOrderItem,
  type ReportProductCatalogItem,
  type ReportReturnMovement,
  type ReportServiceOrder,
  type ReportUnit,
} from "./calculate";

const org1 = "11111111-1111-4111-8111-111111111111";

const unitAssistance: ReportUnit = {
  id: "aaaa1111-1111-4111-8111-111111111111",
  organization_id: org1,
  name: "Assistência Técnica Central",
  type: "TECHNICAL_ASSISTANCE",
};

const unitStore: ReportUnit = {
  id: "bbbb2222-2222-4222-8222-222222222222",
  organization_id: org1,
  name: "Loja e Delivery Shopping",
  type: "STORE_DELIVERY",
};

describe("Fuso horário e limites de dia comercial (America/Sao_Paulo)", () => {
  it("converte corretamente venda às 22h30 local (01h30 UTC do dia seguinte) para o dia local correto", () => {
    // 22:30 no horário de Brasília em 15/11/2026 é 2026-11-16T01:30:00Z em UTC (UTC-3)
    const utcDateStr = "2026-11-16T01:30:00.000Z";
    const localDay = getLocalDateString(utcDateStr);
    expect(localDay).toBe("2026-11-15");

    // Deve estar contido no período de 15/11
    expect(isDateInPeriod(utcDateStr, "2026-11-15", "2026-11-15")).toBe(true);
    // NÃO deve estar contido em 16/11
    expect(isDateInPeriod(utcDateStr, "2026-11-16", "2026-11-16")).toBe(false);
  });
});

describe("Vendas da unidade: composição por canal e regras de faturamento", () => {
  it("aloca balcão na conclusão, delivery na entrega (31/10 criado vs 01/11 entregue), e OS na data de faturamento mesmo se editada depois", () => {
    const counterSales: ReportCounterSale[] = [
      {
        id: "cs-1",
        organization_id: org1,
        business_unit_id: unitStore.id,
        customer_id: null,
        status: "COMPLETED",
        subtotal: 100,
        discount: 10,
        total: 90,
        // Venda às 22h30 do dia 31/10 (01h30 UTC de 01/11)
        created_at: "2026-11-01T01:30:00.000Z",
      },
    ];

    const onlineOrders: ReportOnlineOrder[] = [
      // Pedido criado em 31/10 mas entregue em 01/11
      {
        id: "oo-1",
        organization_id: org1,
        business_unit_id: unitStore.id,
        status: "DELIVERED",
        subtotal: 150,
        discount: 0,
        delivery_fee: 15,
        total: 165,
        created_at: "2026-10-31T20:00:00.000Z",
        delivered_at: "2026-11-01T15:00:00.000Z",
      },
      // Pedido cancelado em 01/11 (não deve pontuar)
      {
        id: "oo-2",
        organization_id: org1,
        business_unit_id: unitStore.id,
        status: "CANCELLED",
        subtotal: 200,
        discount: 0,
        delivery_fee: 10,
        total: 210,
        created_at: "2026-11-01T10:00:00.000Z",
      },
    ];

    const serviceOrders: ReportServiceOrder[] = [
      // O.S. faturada em 01/11, mas editada (updated_at) em 05/11
      {
        id: "os-1",
        organization_id: org1,
        business_unit_id: unitAssistance.id,
        status: "FATURADO",
        total: 350,
        billed_at: "2026-11-01T14:00:00.000Z",
        updated_at: "2026-11-05T18:00:00.000Z",
      },
      // O.S. da assistência NÃO deve aparecer na Loja/Delivery
      {
        id: "os-2",
        organization_id: org1,
        business_unit_id: unitAssistance.id,
        status: "FATURADO",
        total: 500,
        billed_at: "2026-11-01T16:00:00.000Z",
      },
    ];

    // Consulta para Loja/Delivery no dia 31/10
    const storeOct31 = calculateUnitSales({
      unit: unitStore,
      organizationId: org1,
      from: "2026-10-31",
      to: "2026-10-31",
      counterSales,
      onlineOrders,
      serviceOrders,
    });
    // O pedido criado em 31/10 não foi entregue em 31/10, mas a venda das 22h30 é de 31/10 local
    expect(storeOct31.counterTotal).toBe(90);
    expect(storeOct31.deliveryTotal).toBe(0); // Não foi entregue em 31/10
    expect(storeOct31.serviceOrderTotal).toBe(0); // Loja não tem O.S.
    expect(storeOct31.totalSales).toBe(90);

    // Consulta para Loja/Delivery no dia 01/11
    const storeNov01 = calculateUnitSales({
      unit: unitStore,
      organizationId: org1,
      from: "2026-11-01",
      to: "2026-11-01",
      counterSales,
      onlineOrders,
      serviceOrders,
    });
    expect(storeNov01.counterTotal).toBe(0); // Venda das 22h30 ficou em 31/10
    expect(storeNov01.deliveryTotal).toBe(165); // Pedido entregue em 01/11
    expect(storeNov01.serviceOrderTotal).toBe(0);
    expect(storeNov01.totalSales).toBe(165);

    // Consulta para Assistência Técnica em 01/11
    const assistanceNov01 = calculateUnitSales({
      unit: unitAssistance,
      organizationId: org1,
      from: "2026-11-01",
      to: "2026-11-01",
      counterSales,
      onlineOrders,
      serviceOrders,
    });
    // Ambas as OS pertencem à Assistência e foram faturadas em 01/11
    expect(assistanceNov01.serviceOrderTotal).toBe(850);
    expect(assistanceNov01.deliveryTotal).toBe(0);
    expect(assistanceNov01.totalSales).toBe(850);
  });

  it("diferencia período vazio confirmado (hasFailure: false, zero) de falha de leitura (hasFailure: true)", () => {
    // Período vazio confirmado
    const emptyPeriod = calculateUnitSales({
      unit: unitStore,
      organizationId: org1,
      from: "2026-05-01",
      to: "2026-05-31",
      counterSales: [],
      onlineOrders: [],
      serviceOrders: [],
    });
    expect(emptyPeriod.totalSales).toBe(0);
    expect(emptyPeriod.hasFailure).toBe(false);

    // Falha de leitura parcial
    const failedRead = calculateUnitSales({
      unit: unitStore,
      organizationId: org1,
      from: "2026-05-01",
      to: "2026-05-31",
      counterSales: [],
      onlineOrders: null,
      serviceOrders: [],
    });
    expect(failedRead.hasFailure).toBe(true);
    expect(failedRead.deliveryTotal).toBeNull();
  });
});

describe("Ranking para reposição", () => {
  it("exibe quantidade líquida vendida no período, saldo atual (inclusive em períodos passados) e estoque mínimo cadastrado", () => {
    // Caso do requisito: Uma venda de 18 unidades com saldo atual 2 e mínimo 5 deve exibir os três valores na linha correta
    const products: ReportProductCatalogItem[] = [
      {
        id: "prod-cable-usb",
        organization_id: org1,
        business_unit_id: unitStore.id,
        name: "Cabo USB-C Trançado",
        sku: "CAB-USBC-01",
        minimum_stock: 5,
        current_stock: 2,
        is_accessory: true,
      },
      {
        id: "prod-capa-silicone",
        organization_id: org1,
        business_unit_id: unitStore.id,
        name: "Capa Silicone Transparente",
        sku: "CAP-SIL-01",
        minimum_stock: null, // Sem mínimo cadastrado
        current_stock: 12,
        is_accessory: true,
      },
      {
        id: "prod-pelicula-3d",
        organization_id: org1,
        business_unit_id: unitStore.id,
        name: "Película 3D de Vidro",
        sku: "PEL-3D-01",
        minimum_stock: 10,
        current_stock: 0,
        is_accessory: true,
      },
    ];

    const sales: ReportCounterSale[] = [
      {
        id: "s-1",
        organization_id: org1,
        business_unit_id: unitStore.id,
        customer_id: null,
        status: "COMPLETED",
        subtotal: 360,
        discount: 0,
        total: 360,
        created_at: "2026-10-15T10:00:00.000Z", // Período passado
      },
      {
        id: "s-2",
        organization_id: org1,
        business_unit_id: unitStore.id,
        customer_id: null,
        status: "COMPLETED",
        subtotal: 50,
        discount: 0,
        total: 50,
        created_at: "2026-10-16T11:00:00.000Z",
      },
      {
        id: "s-cancelled",
        organization_id: org1,
        business_unit_id: unitStore.id,
        customer_id: null,
        status: "CANCELLED",
        subtotal: 200,
        discount: 0,
        total: 200,
        created_at: "2026-10-17T12:00:00.000Z",
      },
    ];

    const saleItems: ReportCounterSaleItem[] = [
      {
        sale_id: "s-1",
        organization_id: org1,
        product_id: "prod-cable-usb",
        quantity: 20,
        unit_price: 18,
        total: 360,
      },
      {
        sale_id: "s-2",
        organization_id: org1,
        product_id: "prod-capa-silicone",
        quantity: 5,
        unit_price: 10,
        total: 50,
      },
      {
        sale_id: "s-cancelled",
        organization_id: org1,
        product_id: "prod-cable-usb",
        quantity: 10,
        unit_price: 18,
        total: 180,
      },
    ];

    // Estorno de 2 unidades do Cabo USB-C
    const returnMovements: ReportReturnMovement[] = [
      {
        organization_id: org1,
        business_unit_id: unitStore.id,
        product_id: "prod-cable-usb",
        type: "RETURN",
        quantity: 2,
        reference_type: "SALE",
        reference_id: "s-1",
      },
    ];

    const ranking = buildReplenishmentRankingReport({
      unit: unitStore,
      organizationId: org1,
      from: "2026-10-01",
      to: "2026-10-31",
      products,
      sales,
      saleItems,
      returnMovements,
    });

    expect(ranking.rows).toHaveLength(2);

    // 1º lugar: Cabo USB-C -> 20 vendidas - 2 estornadas = 18 líquidas
    // Saldo atual = 2, estoque mínimo = 5
    const row1 = ranking.rows[0]!;
    expect(row1.rank).toBe(1);
    expect(row1.sku).toBe("CAB-USBC-01");
    expect(row1.netQuantitySold).toBe(18);
    expect(row1.currentStock).toBe(2);
    expect(row1.minimumStock).toBe(5);

    // 2º lugar: Capa Silicone -> 5 líquidas, saldo atual 12, mínimo não cadastrado (null)
    const row2 = ranking.rows[1]!;
    expect(row2.rank).toBe(2);
    expect(row2.sku).toBe("CAP-SIL-01");
    expect(row2.netQuantitySold).toBe(5);
    expect(row2.currentStock).toBe(12);
    expect(row2.minimumStock).toBeNull();
  });

  it("respeita desempate por nome e suporta mesmo SKU com saldos diferentes em ambientes distintos", () => {
    // Unidade A (Assistência) e Unidade B (Loja) com o mesmo SKU mas cadastros e saldos independentes
    const prodUnitA: ReportProductCatalogItem = {
      id: "prod-a-display",
      organization_id: org1,
      business_unit_id: unitAssistance.id,
      name: "Display iPhone 13 OLED",
      sku: "DISP-IP13",
      minimum_stock: 3,
      current_stock: 1, // Saldo na assistência
      is_accessory: false,
    };

    const prodUnitB: ReportProductCatalogItem = {
      id: "prod-b-display",
      organization_id: org1,
      business_unit_id: unitStore.id,
      name: "Display iPhone 13 OLED",
      sku: "DISP-IP13",
      minimum_stock: 1,
      current_stock: 8, // Saldo na loja
      is_accessory: false,
    };

    const sales: ReportCounterSale[] = [
      {
        id: "sale-os-prod-a",
        organization_id: org1,
        business_unit_id: unitAssistance.id,
        customer_id: null,
        status: "COMPLETED",
        subtotal: 500,
        discount: 0,
        total: 500,
        created_at: "2026-11-10T10:00:00Z",
      },
      {
        id: "sale-store-prod-b",
        organization_id: org1,
        business_unit_id: unitStore.id,
        customer_id: null,
        status: "COMPLETED",
        subtotal: 500,
        discount: 0,
        total: 500,
        created_at: "2026-11-10T10:00:00Z",
      },
    ];

    const saleItems: ReportCounterSaleItem[] = [
      {
        sale_id: "sale-os-prod-a",
        organization_id: org1,
        product_id: "prod-a-display",
        quantity: 2,
        unit_price: 250,
        total: 500,
      },
      {
        sale_id: "sale-store-prod-b",
        organization_id: org1,
        product_id: "prod-b-display",
        quantity: 4,
        unit_price: 125,
        total: 500,
      },
    ];

    const rankingAssistance = buildReplenishmentRankingReport({
      unit: unitAssistance,
      organizationId: org1,
      products: [prodUnitA, prodUnitB], // O catálogo contém os produtos de ambas as unidades
      sales,
      saleItems,
    });

    // Como o escopo é a assistência, apenas o produto da assistência aparece
    expect(rankingAssistance.rows).toHaveLength(1);
    expect(rankingAssistance.rows[0]?.productId).toBe("prod-a-display");
    expect(rankingAssistance.rows[0]?.currentStock).toBe(1);
    expect(rankingAssistance.rows[0]?.minimumStock).toBe(3);
    expect(rankingAssistance.rows[0]?.netQuantitySold).toBe(2);

    const rankingStore = buildReplenishmentRankingReport({
      unit: unitStore,
      organizationId: org1,
      products: [prodUnitA, prodUnitB],
      sales,
      saleItems,
    });

    expect(rankingStore.rows).toHaveLength(1);
    expect(rankingStore.rows[0]?.productId).toBe("prod-b-display");
    expect(rankingStore.rows[0]?.currentStock).toBe(8);
    expect(rankingStore.rows[0]?.minimumStock).toBe(1);
    expect(rankingStore.rows[0]?.netQuantitySold).toBe(4);
    expect(rankingStore.rows[0]?.minimumStock).toBe(1);
  });
});

describe("attachBillingDates, isolamento de canais e escopo current", () => {
  it("usa o histórico de faturamento mais recente por O.S., marca lacuna sem histórico e filtra corretamente no período", () => {
    const rawOrders: ReportServiceOrder[] = [
      {
        id: "os-in-period",
        organization_id: org1,
        business_unit_id: unitAssistance.id,
        status_code: "FATURADO",
        total: 420,
        created_at: "2026-10-01T10:00:00.000Z",
        updated_at: "2026-11-28T15:00:00.000Z",
      },
      {
        id: "os-out-of-period",
        organization_id: org1,
        business_unit_id: unitAssistance.id,
        status_code: "FECHADO",
        total: 300,
        created_at: "2026-11-15T10:00:00.000Z",
        updated_at: "2026-11-16T10:00:00.000Z",
      },
      {
        id: "os-no-history",
        organization_id: org1,
        business_unit_id: unitAssistance.id,
        status_code: "FATURADO",
        total: 199,
        created_at: "2026-11-12T10:00:00.000Z",
      },
    ];

    const enriched = attachBillingDates(rawOrders, [
      { service_order_id: "os-in-period", changed_at: "2026-10-20T12:00:00.000Z" },
      { service_order_id: "os-in-period", changed_at: "2026-11-10T18:00:00.000Z" },
      { service_order_id: "os-out-of-period", changed_at: "2026-10-31T18:00:00.000Z" },
    ]);

    expect(enriched[0]?.history_billed_at).toBe("2026-11-10T18:00:00.000Z");
    expect(enriched[1]?.history_billed_at).toBe("2026-10-31T18:00:00.000Z");
    expect(enriched[2]?.history_billed_at).toBeNull();

    const summary = calculateUnitSales({
      unit: unitAssistance,
      organizationId: org1,
      from: "2026-11-01",
      to: "2026-11-30",
      sales: [],
      serviceOrders: enriched,
    });

    expect(summary.serviceOrderTotal).toBe(420);
    expect(summary.serviceOrdersCount).toBe(1);
    expect(summary.legacyGapsCount).toBe(1);
    expect(summary.totalSales).toBe(420);
  });

  it("impede mistura entre ambientes mesmo com registros de outro canal", () => {
    const leakedOnlineOrders: ReportOnlineOrder[] = [
      {
        id: "oo-leak",
        organization_id: org1,
        business_unit_id: unitAssistance.id, // mesmo id proposital para validar bloqueio por tipo
        status: "DELIVERED",
        total: 250,
        created_at: "2026-11-10T12:00:00.000Z",
        delivered_at: "2026-11-10T13:00:00.000Z",
      },
    ];

    const leakedOnlineItems: ReportOnlineOrderItem[] = [
      {
        order_id: "oo-leak",
        organization_id: org1,
        product_id: "prod-leak",
        product_name: "Item Delivery",
        sku: "DLV-999",
        quantity: 3,
        unit_price: 80,
        total: 240,
      },
    ];

    const leakedServiceOrders: ReportServiceOrder[] = [
      {
        id: "os-leak",
        organization_id: org1,
        business_unit_id: unitStore.id, // mesmo id proposital para validar bloqueio por tipo
        status_code: "FATURADO",
        total: 500,
        history_billed_at: "2026-11-10T14:00:00.000Z",
      },
    ];

    const assistanceSummary = calculateUnitSales({
      unit: unitAssistance,
      organizationId: org1,
      from: "2026-11-01",
      to: "2026-11-30",
      sales: [],
      onlineOrders: leakedOnlineOrders,
      serviceOrders: [],
    });
    expect(assistanceSummary.deliveryTotal).toBe(0);
    expect(assistanceSummary.totalSales).toBe(0);

    const rankingAssistance = buildReplenishmentRankingReport({
      unit: unitAssistance,
      scopedUnitId: unitAssistance.id,
      organizationId: org1,
      from: "2026-11-01",
      to: "2026-11-30",
      products: [
        {
          id: "prod-leak",
          organization_id: org1,
          business_unit_id: unitAssistance.id,
          name: "Item Delivery",
          sku: "DLV-999",
          is_accessory: false,
          current_stock: 10,
        },
      ],
      sales: [],
      onlineOrders: leakedOnlineOrders,
      onlineOrderItems: leakedOnlineItems,
    });
    expect(rankingAssistance.rows).toHaveLength(0);

    const storeSummary = calculateUnitSales({
      unit: unitStore,
      organizationId: org1,
      from: "2026-11-01",
      to: "2026-11-30",
      sales: [],
      onlineOrders: [],
      serviceOrders: leakedServiceOrders,
    });
    expect(storeSummary.serviceOrderTotal).toBe(0);
    expect(storeSummary.totalSales).toBe(0);
  });

  it("mantém o escopo restrito à unidade ativa quando scope=current", () => {
    const resolved = resolveAuthorizedReportScope({
      scope: "current",
      current: unitAssistance,
      units: [unitAssistance, unitStore],
      organizationId: org1,
    });

    expect(resolved.selectedUnit?.id).toBe(unitAssistance.id);
    expect(resolved.scopedUnitIds).toEqual([unitAssistance.id]);
  });
});

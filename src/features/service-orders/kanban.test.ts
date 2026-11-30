import { describe, expect, it } from "vitest";

type KanbanStatus = {
  id: string;
  name: string;
  code: string;
  color: string;
  order_index: number;
};

type KanbanOrder = {
  id: string;
  number: string;
  status_id: string;
  status_code: string;
  customer_name: string;
  customer_cpf: string | null;
  equipment: string;
  imei: string | null;
  created_at: string;
  status_entered_at: string;
};

// Helper function simulating the Kanban filtering, sorting, and grouping logic
function groupAndFilterKanban({
  statuses,
  orders,
  query,
}: {
  statuses: KanbanStatus[];
  orders: KanbanOrder[];
  query: string;
}) {
  const normalizedQuery = query.trim().toLowerCase();

  const filtered = orders.filter((order) => {
    if (!normalizedQuery) return true;
    return (
      order.number.toLowerCase().includes(normalizedQuery) ||
      (order.customer_name && order.customer_name.toLowerCase().includes(normalizedQuery)) ||
      (order.customer_cpf && order.customer_cpf.replace(/\D/g, "").includes(normalizedQuery.replace(/\D/g, ""))) ||
      (order.imei && order.imei.toLowerCase().includes(normalizedQuery)) ||
      (order.equipment && order.equipment.toLowerCase().includes(normalizedQuery))
    );
  });

  const sortedStatuses = [...statuses].sort((a, b) => a.order_index - b.order_index);

  return sortedStatuses.map((status) => {
    let columnOrders = filtered.filter((order) => order.status_id === status.id || order.status_code === status.code);

    // Prioritize oldest entry in "AGUARDANDO_RETIRADA"
    if (status.code === "AGUARDANDO_RETIRADA") {
      columnOrders = [...columnOrders].sort(
        (a, b) => new Date(a.status_entered_at).getTime() - new Date(b.status_entered_at).getTime(),
      );
    }

    return {
      status,
      count: columnOrders.length,
      orders: columnOrders,
    };
  });
}

describe("Kanban de Ordens de Serviço", () => {
  const statuses: KanbanStatus[] = [
    { id: "st-1", code: "RECEBIDO", name: "Recebido", color: "#64748b", order_index: 10 },
    { id: "st-2", code: "EM_DIAGNOSTICO", name: "Em Diagnóstico", color: "#f59e0b", order_index: 20 },
    { id: "st-3", code: "AGUARDANDO_APROVACAO", name: "Aguardando Aprovação", color: "#8b5cf6", order_index: 30 },
    { id: "st-4", code: "EM_REPARO", name: "Em Reparo", color: "#3b82f6", order_index: 40 },
    { id: "st-5", code: "AGUARDANDO_RETIRADA", name: "Aguardando Retirada", color: "#10b981", order_index: 50 },
    { id: "st-6", code: "FATURADO", name: "Faturado / Concluído", color: "#059669", order_index: 60 },
  ];

  it("organiza colunas na ordem operacional configurada e exibe etapas vazias com contagem 0", () => {
    const orders: KanbanOrder[] = [
      {
        id: "os-101",
        number: "OS-00101",
        status_id: "st-1",
        status_code: "RECEBIDO",
        customer_name: "Carlos Santos",
        customer_cpf: "123.456.789-00",
        equipment: "iPhone 12",
        imei: "358923091234567",
        created_at: "2026-11-20T10:00:00Z",
        status_entered_at: "2026-11-20T10:00:00Z",
      },
    ];

    const columns = groupAndFilterKanban({ statuses, orders, query: "" });

    expect(columns).toHaveLength(6);
    expect(columns.map((c) => c.status.code)).toEqual([
      "RECEBIDO",
      "EM_DIAGNOSTICO",
      "AGUARDANDO_APROVACAO",
      "EM_REPARO",
      "AGUARDANDO_RETIRADA",
      "FATURADO",
    ]);

    // Coluna 1 tem contagem 1
    expect(columns[0]?.count).toBe(1);
    expect(columns[0]?.orders[0]?.number).toBe("OS-00101");

    // Colunas vazias têm contagem 0
    expect(columns[1]?.count).toBe(0);
    expect(columns[1]?.orders).toHaveLength(0);
  });

  it("prioriza a entrada mais antiga na coluna Aguardando retirada", () => {
    const orders: KanbanOrder[] = [
      {
        id: "os-new",
        number: "OS-00201",
        status_id: "st-5",
        status_code: "AGUARDANDO_RETIRADA",
        customer_name: "Mariana Silva",
        customer_cpf: null,
        equipment: "Samsung Galaxy S22",
        imei: null,
        created_at: "2026-11-22T08:00:00Z",
        status_entered_at: "2026-11-25T14:30:00Z", // Entrou há 4 dias
      },
      {
        id: "os-oldest",
        number: "OS-00150",
        status_id: "st-5",
        status_code: "AGUARDANDO_RETIRADA",
        customer_name: "João da Silva",
        customer_cpf: null,
        equipment: "Motorola Edge 30",
        imei: null,
        created_at: "2026-11-10T08:00:00Z",
        status_entered_at: "2026-11-12T09:00:00Z", // Entrou há 17 dias (mais antiga nessa etapa!)
      },
      {
        id: "os-middle",
        number: "OS-00180",
        status_id: "st-5",
        status_code: "AGUARDANDO_RETIRADA",
        customer_name: "Beatriz Costa",
        customer_cpf: null,
        equipment: "Xiaomi Redmi Note 11",
        imei: null,
        created_at: "2026-11-15T08:00:00Z",
        status_entered_at: "2026-11-18T10:00:00Z",
      },
    ];

    const columns = groupAndFilterKanban({ statuses, orders, query: "" });
    const waitingCol = columns.find((c) => c.status.code === "AGUARDANDO_RETIRADA");

    expect(waitingCol?.count).toBe(3);
    // A mais antiga deve ser a primeira do array (topo do cartão)
    expect(waitingCol?.orders[0]?.id).toBe("os-oldest");
    expect(waitingCol?.orders[1]?.id).toBe("os-middle");
    expect(waitingCol?.orders[2]?.id).toBe("os-new");
  });

  it("busca em todo o conjunto por número de OS, IMEI, nome de cliente ou CPF", () => {
    const orders: KanbanOrder[] = [
      {
        id: "os-1",
        number: "OS-00999",
        status_id: "st-1",
        status_code: "RECEBIDO",
        customer_name: "Roberto Miranda",
        customer_cpf: "987.654.321-11",
        equipment: "MacBook Air M1",
        imei: "IMEI998877",
        created_at: "2026-11-20T10:00:00Z",
        status_entered_at: "2026-11-20T10:00:00Z",
      },
      {
        id: "os-2",
        number: "OS-00888",
        status_id: "st-4",
        status_code: "EM_REPARO",
        customer_name: "Fernanda Lima",
        customer_cpf: "111.222.333-44",
        equipment: "Dell Inspiron 15",
        imei: null,
        created_at: "2026-11-21T10:00:00Z",
        status_entered_at: "2026-11-21T10:00:00Z",
      },
    ];

    // Busca por IMEI
    const byImei = groupAndFilterKanban({ statuses, orders, query: "998877" });
    expect(byImei.flatMap((c) => c.orders)).toHaveLength(1);
    expect(byImei.flatMap((c) => c.orders)[0]?.number).toBe("OS-00999");

    // Busca por CPF sem pontuação
    const byCpf = groupAndFilterKanban({ statuses, orders, query: "11122233344" });
    expect(byCpf.flatMap((c) => c.orders)).toHaveLength(1);
    expect(byCpf.flatMap((c) => c.orders)[0]?.customer_name).toBe("Fernanda Lima");

    // Busca por número de OS
    const byNumber = groupAndFilterKanban({ statuses, orders, query: "00999" });
    expect(byNumber.flatMap((c) => c.orders)).toHaveLength(1);
  });
});

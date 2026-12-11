import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NewOrderNotifier } from "./new-order-notifier";

const mocks = vi.hoisted(() => {
  const channel = {
    on: vi.fn<(_type: string, filter: { event: string; filter: string }, callback: () => void) => void>(),
    subscribe: vi.fn<(callback: (status: string) => void) => void>(),
  };

  return {
    channel,
    client: { channel: vi.fn(() => channel), removeChannel: vi.fn() },
    router: { refresh: vi.fn() },
  };
});

vi.mock("next/navigation", () => ({ useRouter: () => mocks.router }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => mocks.client }));

function advance(ms: number) {
  act(() => vi.advanceTimersByTime(ms));
}

function emitOrderEvent(event: "INSERT" | "UPDATE") {
  const binding = mocks.channel.on.mock.calls.find(([, filter]) => filter.event === event);
  expect(binding).toBeDefined();
  act(() => binding?.[2]());
}

describe("atualização dos pedidos", () => {
  let visibility: DocumentVisibilityState;
  let online: boolean;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    visibility = "visible";
    online = true;
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("consulta o funil periodicamente quando o WebSocket não abre", () => {
    mocks.channel.subscribe.mockImplementationOnce(() => {
      throw new Error("WebSocket indisponível");
    });
    render(<NewOrderNotifier businessUnitId="loja-1" autoRefresh />);

    advance(9_999);
    expect(mocks.router.refresh).not.toHaveBeenCalled();
    advance(201);
    expect(mocks.router.refresh).toHaveBeenCalledTimes(1);
    advance(10_200);
    expect(mocks.router.refresh).toHaveBeenCalledTimes(2);
  });

  it("reconsulta na assinatura e agrupa eventos de criação e mudança de status da própria unidade", () => {
    render(<NewOrderNotifier businessUnitId="loja-1" autoRefresh />);

    expect(mocks.client.channel).toHaveBeenCalledOnce();
    expect(mocks.channel.on.mock.calls.map(([, filter]) => filter)).toEqual([
      { event: "INSERT", schema: "public", table: "online_orders", filter: "business_unit_id=eq.loja-1" },
      { event: "UPDATE", schema: "public", table: "online_orders", filter: "business_unit_id=eq.loja-1" },
    ]);
    act(() => mocks.channel.subscribe.mock.calls[0][0]("SUBSCRIBED"));
    emitOrderEvent("INSERT");
    emitOrderEvent("UPDATE");
    advance(200);
    expect(mocks.router.refresh).toHaveBeenCalledTimes(1);

    emitOrderEvent("UPDATE");
    advance(200);
    expect(mocks.router.refresh).toHaveBeenCalledTimes(2);
  });

  it("pausa em segundo plano ou sem rede e atualiza ao voltar à aba ou à rede", () => {
    const { unmount } = render(<NewOrderNotifier businessUnitId="loja-1" autoRefresh />);

    visibility = "hidden";
    document.dispatchEvent(new Event("visibilitychange"));
    advance(30_000);
    expect(mocks.router.refresh).not.toHaveBeenCalled();

    visibility = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    advance(200);
    expect(mocks.router.refresh).toHaveBeenCalledTimes(1);

    online = false;
    window.dispatchEvent(new Event("offline"));
    advance(30_000);
    expect(mocks.router.refresh).toHaveBeenCalledTimes(1);

    online = true;
    window.dispatchEvent(new Event("online"));
    advance(200);
    expect(mocks.router.refresh).toHaveBeenCalledTimes(2);

    window.dispatchEvent(new Event("focus"));
    unmount();
    window.dispatchEvent(new Event("focus"));
    advance(30_000);
    expect(mocks.router.refresh).toHaveBeenCalledTimes(2);
    expect(mocks.client.removeChannel).toHaveBeenCalledWith(mocks.channel);
  });

  it("mantém no Histórico o aviso de novos pedidos sem consultas periódicas", () => {
    render(<NewOrderNotifier businessUnitId="loja-1" autoRefresh={false} />);

    expect(mocks.channel.on).toHaveBeenCalledOnce();
    advance(30_000);
    window.dispatchEvent(new Event("focus"));
    advance(200);
    expect(mocks.router.refresh).not.toHaveBeenCalled();

    emitOrderEvent("INSERT");
    advance(200);
    expect(mocks.router.refresh).toHaveBeenCalledOnce();
  });
});

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerOrderPrint } from "./order-print-action";
import { OrderPrintButton } from "./order-print-button";

vi.mock("./order-print-action", () => ({ registerOrderPrint: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const orderId = "2d0e29ab-af5a-4a0a-a490-adc34af30453";

describe("impressão do pedido", () => {
  it("registra a solicitação só após o clique e abre o diálogo depois do registro", async () => {
    vi.mocked(registerOrderPrint).mockClear().mockResolvedValue({});
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    render(<OrderPrintButton orderId={orderId} width={58} />);
    expect(registerOrderPrint).not.toHaveBeenCalled();
    expect(print).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Imprimir recibo" }));
    await waitFor(() => expect(print).toHaveBeenCalledOnce());
    expect(registerOrderPrint).toHaveBeenCalledWith({ orderId, width: 58 });
    expect(vi.mocked(registerOrderPrint).mock.invocationCallOrder.at(-1)).toBeLessThan(print.mock.invocationCallOrder[0]);
  });

  it("não abre o diálogo se o registro de impressão falhar", async () => {
    vi.mocked(registerOrderPrint).mockResolvedValue({ error: "Não foi possível registrar a impressão." });
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    render(<OrderPrintButton orderId={orderId} width={80} />);
    fireEvent.click(screen.getByRole("button", { name: "Imprimir recibo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível registrar a impressão.");
    expect(print).not.toHaveBeenCalled();
  });
});

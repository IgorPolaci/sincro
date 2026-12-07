import { describe, expect, it } from "vitest";
import {
  buildCustomerSearchOrFilter,
  filterCustomersLocally,
  formatCustomerMeta,
  type CustomerOption,
} from "./customer-search";

const sampleCustomers: CustomerOption[] = [
  {
    id: "1",
    name: "Adão Carlos Costa",
    document: "091.625.589-19",
    phone: "(44) 99724-5939",
    whatsapp: "44997245939",
  },
  {
    id: "2",
    name: "Adão Carlos Costa",
    document: "12345678900",
    phone: "1133334444",
    whatsapp: null,
  },
  {
    id: "3",
    name: "Wellington Gavioli",
    document: null,
    phone: null,
    whatsapp: "(44) 98888-1111",
  },
];

describe("buildCustomerSearchOrFilter", () => {
  it("returns null for blank or single-punctuation queries", () => {
    expect(buildCustomerSearchOrFilter("")).toBeNull();
    expect(buildCustomerSearchOrFilter("   ")).toBeNull();
    expect(buildCustomerSearchOrFilter("(),%")).toBeNull();
  });

  it("builds sanitized clauses for name and formatted CPF/phone", () => {
    const filter = buildCustomerSearchOrFilter("091.625.589-19");
    expect(filter).toContain("name.ilike.%091.625.589-19%");
    expect(filter).toContain("document.ilike.%091.625.589-19%");
    expect(filter).toContain("document.ilike.%09162558919%");
    expect(filter).toContain("phone.ilike.%09162558919%");
    expect(filter).toContain("whatsapp.ilike.%09162558919%");
  });

  it("strips postgrest delimiter characters", () => {
    const filter = buildCustomerSearchOrFilter("Adão, (test)%");
    expect(filter).toBe(
      "name.ilike.%Adão test%,document.ilike.%Adão test%,phone.ilike.%Adão test%,whatsapp.ilike.%Adão test%",
    );
  });
});

describe("filterCustomersLocally", () => {
  it("filters by accent-insensitive and case-insensitive name", () => {
    const results = filterCustomersLocally(sampleCustomers, "adao");
    expect(results).toHaveLength(2);
    expect(results.map((c) => c.id)).toEqual(["1", "2"]);
  });

  it("filters by formatted or unformatted CPF/CNPJ", () => {
    expect(filterCustomersLocally(sampleCustomers, "09162558919").map((c) => c.id)).toEqual(["1"]);
    expect(filterCustomersLocally(sampleCustomers, "123.456.789-00").map((c) => c.id)).toEqual([
      "2",
    ]);
  });

  it("filters by formatted or unformatted phone and whatsapp", () => {
    expect(filterCustomersLocally(sampleCustomers, "98888-1111").map((c) => c.id)).toEqual(["3"]);
    expect(filterCustomersLocally(sampleCustomers, "44997245939").map((c) => c.id)).toEqual(["1"]);
  });
});

describe("formatCustomerMeta", () => {
  it("formats CPF/CNPJ and phone cleanly", () => {
    expect(formatCustomerMeta(sampleCustomers[0])).toBe(
      "CPF/CNPJ: 091.625.589-19 • Tel: 44997245939",
    );
    expect(formatCustomerMeta(sampleCustomers[2])).toBe("Tel: (44) 98888-1111");
    expect(
      formatCustomerMeta({
        id: "4",
        name: "Sem Dados",
        document: null,
        phone: null,
        whatsapp: null,
      }),
    ).toBe("Sem documento ou telefone cadastrado");
  });
});

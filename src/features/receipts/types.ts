import type {
  ReceiptCondition,
  ReceiptItemKind,
  ReceiptPaymentMethod,
} from "./receipt-text";

export type ReceiptIssuerSnapshot = {
  name: string;
  document: string;
  address: string;
  phone: string;
  email?: string | null;
  logo_url?: string | null;
};

export type ReceiptPaymentItem = {
  method: ReceiptPaymentMethod;
  amount: number;
  installments?: number | null;
};

export type ReceiptItemRecord = {
  id: string;
  receipt_id: string;
  kind: ReceiptItemKind;
  description: string;
  brand: string | null;
  model: string | null;
  color: string | null;
  ram: string | null;
  storage: string | null;
  imei1: string | null;
  imei2: string | null;
  serial: string | null;
  condition: ReceiptCondition;
  quantity: number;
  unit_price: number;
  discount: number;
  total: number;
  position: number;
  product_id: string | null;
};

export type ReceiptRecord = {
  id: string;
  organization_id: string;
  business_unit_id: string;
  number: string;
  status: "ISSUED" | "CANCELLED";
  customer_id: string | null;
  customer_name: string;
  customer_document: string | null;
  customer_phone: string | null;
  customer_address: string | null;
  issued_on: string;
  city: string;
  discount: number;
  total: number;
  payments: ReceiptPaymentItem[];
  amount_in_words: string;
  warranty_days: number;
  warranty_text: string;
  notes: string | null;
  show_signatures: boolean;
  source_type: "SERVICE_ORDER" | "SALE" | null;
  source_id: string | null;
  issuer_snapshot: ReceiptIssuerSnapshot;
  printed_count: number;
  last_printed_at: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancellation_reason: string | null;
  created_by: string;
  created_at: string;
  created_by_name?: string | null;
  cancelled_by_name?: string | null;
  items: ReceiptItemRecord[];
};

export type ReceiptCustomerOption = {
  id: string;
  name: string;
  document: string | null;
  phone: string | null;
  whatsapp: string | null;
  city: string | null;
  state: string | null;
  addressSummary: string | null;
  hasAddress: boolean;
};

export type ReceiptProductOption = {
  id: string;
  name: string;
  sku: string;
  sale_price: number;
};

export type ReceiptDraftItem = {
  localId: string;
  kind: ReceiptItemKind;
  description: string;
  brand: string;
  model: string;
  color: string;
  ram: string;
  storage: string;
  imei1: string;
  imei2: string;
  serial: string;
  condition: ReceiptCondition;
  quantity: number;
  unit_price: string;
  discount: string;
  product_id: string | null;
};

export type ReceiptDraftPrefill = {
  source_type: "SERVICE_ORDER" | "SALE" | null;
  source_id: string | null;
  customer: ReceiptCustomerOption | null;
  customer_name: string;
  customer_document: string;
  customer_phone: string;
  customer_address: string;
  discount: number;
  warranty_days: number;
  warranty_text: string;
  notes: string;
  city: string;
  show_signatures: boolean;
  items: Array<Omit<ReceiptDraftItem, "localId">>;
  payments: ReceiptPaymentItem[];
};

export type ImeiDuplicateMatch = {
  receipt_id: string;
  number: string;
  issued_on: string;
  status: string;
  customer_masked: string;
};

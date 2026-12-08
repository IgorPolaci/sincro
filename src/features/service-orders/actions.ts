"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
import { can } from "@/lib/permissions";
import { isBlockedBoardTarget, type KanbanOrder, type KanbanStatus } from "./board-utils";
import { buildCustomerSearchOrFilter, type CustomerOption } from "./customer-search";
import type { BoardQuickFilter } from "@/features/service-orders/dashboard-config";
import { fetchColumnMoreOrders, fetchServiceOrderStatuses } from "./queries";
import {
  checklistItemSchema,
  checklistUpdateSchema,
  loadMoreServiceOrdersSchema,
  parseInitialServiceOrderItems,
  reorderServiceOrderStatusesSchema,
  saveServiceOrderStatusSchema,
  scheduleServiceOrderPickupSchema,
  serviceOrderBillingSchema,
  serviceOrderDocumentSchema,
  serviceOrderItemRemovalSchema,
  serviceOrderNoteSchema,
  serviceOrderPartSchema,
  serviceOrderPhotoRegistrationSchema,
  serviceOrderRefundSchema,
  serviceOrderSchema,
  serviceOrderServiceSchema,
  serviceOrderStatusSchema,
  toggleServiceOrderStatusActiveSchema,
  updateServiceOrderDetailsSchema,
} from "@/lib/validations/service-order";

export type ServiceOrderActionState = { error?: string };
export type ServiceOrderBillingResult = { error?: string; success?: string };

export async function createServiceOrder(_: ServiceOrderActionState, formData: FormData): Promise<ServiceOrderActionState> {
  const parsed = serviceOrderSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const parsedItems = parseInitialServiceOrderItems(
    formData.get("servicesJson"),
    formData.get("partsJson"),
  );
  if ("error" in parsedItems) return { error: parsedItems.error };

  const { current } = await getBusinessUnitContext();
  if (!current || current.type !== 'TECHNICAL_ASSISTANCE') return { error: 'Selecione o segmento Assistência Técnica.' };
  if (!(await can({ businessUnitId: current.id }, 'service_order.create'))) return { error: 'Você não possui permissão para abrir O.S.' };

  const hasInitialItems = parsedItems.services.length > 0 || parsedItems.parts.length > 0;
  if (hasInitialItems && !(await can({ businessUnitId: current.id }, 'service_order.update'))) {
    return { error: 'Você não possui permissão para adicionar serviços ou peças na O.S.' };
  }

  const input = parsed.data;
  const supabase = await createClient();
  const baseParams = {
    p_business_unit_id: current.id, p_customer_id: input.customerId, p_equipment_name: input.equipmentName,
    p_reported_defect: input.reportedDefect, p_brand_name: input.brandName ?? undefined, p_model_name: input.modelName ?? undefined,
    p_serial_number: input.serialNumber ?? undefined, p_imei: input.imei ?? undefined, p_color: input.color ?? undefined, p_voltage: input.voltage ?? undefined,
    p_invoice_number: input.invoiceNumber ?? undefined, p_accessories: input.accessories ?? undefined, p_visible_damage: input.visibleDamage ?? undefined,
    p_general_notes: input.generalNotes ?? undefined, p_access_instructions: input.accessInstructions ?? undefined,
    p_assigned_technician_id: input.assignedTechnicianId ?? undefined, p_estimated_delivery_at: input.estimatedDeliveryAt ?? undefined,
    p_is_warranty: input.isWarranty, p_warranty_reference_id: input.warrantyReferenceId ?? undefined,
  };

  const { data, error } = hasInitialItems
    ? await supabase.rpc('create_service_order_with_items', {
        ...baseParams,
        p_services: parsedItems.services,
        p_parts: parsedItems.parts,
      })
    : await supabase.rpc('create_service_order', baseParams);

  if (error) {
    if (error.message.includes('Acesso negado')) return { error: 'Você não possui permissão para abrir O.S.' };
    if (error.message.includes('Estoque insuficiente')) return { error: 'Estoque insuficiente para uma das peças selecionadas.' };
    if (error.message.includes('Desconto maior')) return { error: error.message };
    if (error.message.includes('Serviço não encontrado') || error.message.includes('Produto não encontrado')) {
      return { error: 'Um dos serviços ou peças selecionados não está mais disponível.' };
    }
    return { error: 'Não foi possível abrir a ordem de serviço.' };
  }
  revalidatePath('/ordens-de-servico');
  revalidatePath('/dashboard');
  redirect(`/ordens-de-servico/${data}`);
}

export async function changeServiceOrderStatus(_: ServiceOrderActionState, formData: FormData): Promise<ServiceOrderActionState> {
  const parsed = serviceOrderStatusSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  if (!(await can({}, 'service_order.update'))) return { error: 'Você não possui permissão para alterar O.S.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_service_order_status', { p_service_order_id: parsed.data.serviceOrderId, p_status_code: parsed.data.statusCode, p_note: parsed.data.note ?? undefined });
  if (error) return { error: error.message.includes('motivo') ? 'Informe o motivo do cancelamento.' : 'Não foi possível alterar o status.' };
  revalidatePath('/ordens-de-servico');
  revalidatePath(`/ordens-de-servico/${parsed.data.serviceOrderId}`);
  revalidatePath('/dashboard');
  revalidatePath('/monitoramento');
  return {};
}

export async function updateServiceOrderStatus(input: {
  serviceOrderId: string;
  statusCode: string;
  note?: string;
}): Promise<{ success?: boolean; error?: string }> {
  const parsed = serviceOrderStatusSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  if (isBlockedBoardTarget(parsed.data.statusCode)) {
    return { error: "Use a ficha da O.S. para faturar/estornar." };
  }
  const { current } = await getBusinessUnitContext();
  if (!current) return { error: "Selecione uma unidade operacional." };
  if (!(await can({ businessUnitId: current.id }, "service_order.update"))) {
    return { error: "Você não possui permissão para alterar o status da O.S." };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_service_order_status", {
    p_service_order_id: parsed.data.serviceOrderId,
    p_status_code: parsed.data.statusCode,
    p_note: parsed.data.note ?? undefined,
  });
  if (error) {
    if (error.message.includes("motivo")) return { error: "Informe o motivo do cancelamento." };
    if (error.message.includes("Acesso negado")) return { error: "Acesso negado para esta transição." };
    return { error: error.message || "Não foi possível alterar o status da O.S." };
  }
  revalidatePath("/ordens-de-servico");
  revalidatePath(`/ordens-de-servico/${parsed.data.serviceOrderId}`);
  revalidatePath("/dashboard");
  revalidatePath("/monitoramento");
  return { success: true };
}

export async function billServiceOrder(input: unknown): Promise<ServiceOrderBillingResult> {
  const parsed = serviceOrderBillingSchema.safeParse(input); if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient(); const { error } = await supabase.rpc('bill_service_order', { p_service_order_id: parsed.data.serviceOrderId, p_payments: parsed.data.payments, p_cash_session_id: undefined });
  if (error) return { error: error.message.includes('Estoque insuficiente') ? error.message : error.message.includes('Pagamentos') ? 'A soma dos pagamentos deve ser igual ao restante da O.S.' : 'Não foi possível faturar a O.S.' };
  revalidatePath(`/ordens-de-servico/${parsed.data.serviceOrderId}`); revalidatePath('/ordens-de-servico'); revalidatePath('/estoque'); revalidatePath('/relatorios'); revalidatePath('/dashboard'); revalidatePath('/monitoramento'); return { success: 'O.S. faturada com sucesso.' };
}

export async function refundServiceOrder(_: ServiceOrderBillingResult, formData: FormData): Promise<ServiceOrderBillingResult> {
  const parsed = serviceOrderRefundSchema.safeParse(Object.fromEntries(formData)); if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient(); const { error } = await supabase.rpc('reverse_service_order_billing', { p_service_order_id: parsed.data.serviceOrderId, p_reason: parsed.data.reason, p_cash_session_id: undefined });
  if (error) return { error: 'Não foi possível estornar a O.S.' };
  revalidatePath(`/ordens-de-servico/${parsed.data.serviceOrderId}`); revalidatePath('/ordens-de-servico'); revalidatePath('/estoque'); revalidatePath('/relatorios'); revalidatePath('/dashboard'); revalidatePath('/monitoramento'); return { success: 'Faturamento estornado e estoque revertido.' };
}

export async function addServiceOrderService(_: ServiceOrderActionState, formData: FormData): Promise<ServiceOrderActionState> {
  const parsed = serviceOrderServiceSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc('add_service_order_service', {
    p_service_order_id: parsed.data.serviceOrderId,
    p_description: parsed.data.description,
    p_quantity: parsed.data.quantity,
    p_unit_price: parsed.data.unitPrice,
    p_discount: parsed.data.discount,
    p_warranty_days: parsed.data.warrantyDays,
    p_service_id: parsed.data.serviceId ?? null,
  });
  if (error) return { error: error.message.includes('não permite') ? 'Esta O.S. não permite novos itens.' : 'Não foi possível adicionar o serviço.' };
  revalidatePath(`/ordens-de-servico/${parsed.data.serviceOrderId}`);
  return {};
}

export async function addServiceOrderPart(_: ServiceOrderActionState, formData: FormData): Promise<ServiceOrderActionState> {
  const parsed = serviceOrderPartSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc('add_service_order_part', { p_service_order_id: parsed.data.serviceOrderId, p_product_id: parsed.data.productId, p_quantity: parsed.data.quantity, p_unit_price: parsed.data.unitPrice, p_discount: parsed.data.discount });
  if (error) return { error: error.message.includes('Estoque insuficiente') ? 'Estoque insuficiente no segmento Assistência Técnica.' : error.message.includes('não permite') ? 'Esta O.S. não permite novos itens.' : 'Não foi possível adicionar a peça.' };
  revalidatePath(`/ordens-de-servico/${parsed.data.serviceOrderId}`);
  return {};
}

export async function removeServiceOrderItem(_: ServiceOrderActionState, formData: FormData): Promise<ServiceOrderActionState> {
  const parsed = serviceOrderItemRemovalSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc('remove_service_order_item', { p_service_order_id: parsed.data.serviceOrderId, p_item_type: parsed.data.itemType, p_item_id: parsed.data.itemId, p_reason: parsed.data.reason });
  if (error) return { error: 'Não foi possível remover o item.' };
  revalidatePath(`/ordens-de-servico/${parsed.data.serviceOrderId}`);
  return {};
}

export async function addChecklistItem(_: ServiceOrderActionState, formData: FormData): Promise<ServiceOrderActionState> {
  const parsed = checklistItemSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc('add_service_order_checklist_item', { p_service_order_id: parsed.data.serviceOrderId, p_label: parsed.data.label });
  if (error) return { error: 'Não foi possível adicionar o item ao check-list.' };
  revalidatePath(`/ordens-de-servico/${parsed.data.serviceOrderId}`);
  return {};
}

export async function updateChecklistItem(_: ServiceOrderActionState, formData: FormData): Promise<ServiceOrderActionState> {
  const parsed = checklistUpdateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_service_order_checklist_item', { p_item_id: parsed.data.itemId, p_checked: parsed.data.checked, p_notes: parsed.data.notes ?? undefined });
  if (error) return { error: 'Não foi possível atualizar o check-list.' };
  revalidatePath(`/ordens-de-servico/${parsed.data.serviceOrderId}`);
  return {};
}

export async function registerServiceOrderPhoto(input: unknown): Promise<ServiceOrderActionState> {
  const parsed = serviceOrderPhotoRegistrationSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { serviceOrderId, caption, storagePath } = parsed.data;
  const [{ current }, supabase] = await Promise.all([getBusinessUnitContext(), createClient()]);
  if (!current || current.type !== 'TECHNICAL_ASSISTANCE') return { error: 'Selecione Assistência Técnica.' };
  const [{ data: org }, { data: order }] = await Promise.all([supabase.rpc('current_organization_id'), supabase.from('service_orders').select('id').eq('id', serviceOrderId).eq('business_unit_id', current.id).maybeSingle()]);
  if (!org || !order) return { error: 'Ordem de serviço não encontrada.' };
  const expectedPrefix = `${org}/${current.id}/${serviceOrderId}/`;
  if (!storagePath.startsWith(expectedPrefix)) return { error: 'Caminho da foto inválido.' };
  const { error } = await supabase.rpc('register_service_order_photo', { p_service_order_id: serviceOrderId, p_storage_path: storagePath, p_caption: caption ?? undefined });
  if (error) return { error: 'Não foi possível vincular a foto à O.S.' };
  revalidatePath(`/ordens-de-servico/${serviceOrderId}`);
  return {};
}

export async function generateServiceOrderDocument(_: ServiceOrderActionState, formData: FormData): Promise<ServiceOrderActionState> {
  const parsed = serviceOrderDocumentSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc('record_service_order_document', { p_service_order_id: parsed.data.serviceOrderId, p_type: parsed.data.type, p_paper_format: parsed.data.paperFormat });
  if (error) return { error: 'Não foi possível gerar o documento.' };
  const query = new URLSearchParams({ type: parsed.data.type, format: parsed.data.paperFormat });
  redirect(`/ordens-de-servico/${parsed.data.serviceOrderId}/imprimir?${query}`);
}

export async function addServiceOrderNote(input: unknown): Promise<ServiceOrderBillingResult> {
  const parsed = serviceOrderNoteSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Revise a anotação." };
  const { current } = await getBusinessUnitContext();
  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return { error: "Selecione o segmento Assistência Técnica." };
  }
  if (!(await can({ businessUnitId: current.id }, "service_order.update"))) {
    return { error: "Você não possui permissão para registrar anotações nesta O.S." };
  }
  const supabase = await createClient();
  const { data: order } = await supabase
    .from("service_orders")
    .select("id")
    .eq("id", parsed.data.serviceOrderId)
    .eq("business_unit_id", current.id)
    .maybeSingle();
  if (!order) return { error: "Ordem de serviço não encontrada." };
  const { error } = await supabase.rpc("add_service_order_note", {
    p_service_order_id: parsed.data.serviceOrderId,
    p_note: parsed.data.note,
  });
  if (error) {
    if (error.message.includes("Acesso negado")) {
      return { error: "Você não possui permissão para registrar anotações nesta O.S." };
    }
    return { error: "Não foi possível salvar a anotação interna." };
  }
  revalidatePath(`/ordens-de-servico/${parsed.data.serviceOrderId}`);
  revalidatePath("/dashboard");
  revalidatePath("/monitoramento");
  return { success: "Anotação interna adicionada." };
}

function mapStatusConfigRpcError(message: string, fallback: string): string {
  const moveMatch = message.match(/Mova as \d+ O\.S\. antes de ocultar\./);
  if (moveMatch) return moveMatch[0];
  if (message.includes("Acesso negado")) return "Você não possui permissão para configurar colunas de O.S.";
  if (message.includes("Já existe uma coluna ativa")) return "Já existe uma coluna ativa com esse nome.";
  if (message.includes("Status protegido")) return "Colunas operacionais protegidas não podem ser ocultadas.";
  if (message.includes("ao menos uma coluna ativa")) return "Mantenha ao menos uma coluna ativa no quadro.";
  if (message.includes("entre 2 e 40")) return "O nome da coluna deve ter entre 2 e 40 caracteres.";
  if (message.includes("Cor de coluna inválida")) return "Selecione uma cor válida para a coluna.";
  if (message.includes("Unidade de negócio inválida") || message.includes("Assistência Técnica")) {
    return "Configuração de colunas disponível apenas na Assistência Técnica.";
  }
  if (message.includes("todas as colunas ativas") || message.includes("duplicados")) {
    return "A ordem enviada não corresponde às colunas ativas atuais. Recarregue a página e tente novamente.";
  }
  if (message.includes("não encontrada")) return "Coluna de status não encontrada.";
  return fallback;
}

export async function loadMoreServiceOrders(input: {
  statusCode: string;
  offset: number;
  q?: string;
  filtro?: BoardQuickFilter;
  tecnico?: string;
}): Promise<{ orders?: KanbanOrder[]; total?: number; hasMore?: boolean; error?: string }> {
  const parsed = loadMoreServiceOrdersSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Parâmetros inválidos para carregar ordens." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sessão expirada. Faça login novamente." };

  const { current } = await getBusinessUnitContext();
  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return { error: "Selecione a unidade Assistência Técnica." };
  }

  if (!(await can({ businessUnitId: current.id }, "service_order.view"))) {
    return { error: "Você não possui permissão para visualizar ordens de serviço." };
  }

  const { data: statusRow } = await supabase
    .from("service_order_statuses")
    .select("id")
    .eq("business_unit_id", current.id)
    .eq("code", parsed.data.statusCode)
    .eq("active", true)
    .maybeSingle();

  if (!statusRow) {
    return { error: "Coluna de status não encontrada." };
  }

  try {
    const result = await fetchColumnMoreOrders(
      supabase,
      current.id,
      statusRow.id,
      parsed.data.offset,
      parsed.data.q,
      undefined,
      {
        statusCode: parsed.data.statusCode,
        filtro: parsed.data.filtro,
        tecnico: parsed.data.tecnico,
      },
    );
    return result;
  } catch {
    return { error: "Não foi possível carregar mais ordens desta coluna." };
  }
}

export async function saveServiceOrderStatusAction(input: {
  statusId?: string | null;
  name: string;
  color: string;
}): Promise<{ status?: KanbanStatus; error?: string }> {
  const parsed = saveServiceOrderStatusSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos para a coluna." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sessão expirada. Faça login novamente." };

  const { current } = await getBusinessUnitContext();
  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return { error: "Selecione a unidade Assistência Técnica." };
  }

  if (!(await can({ businessUnitId: current.id }, "service_catalog.manage"))) {
    return { error: "Você não possui permissão para gerenciar colunas de O.S." };
  }

  const { data, error } = await supabase.rpc("save_service_order_status", {
    p_business_unit_id: current.id,
    p_status_id: parsed.data.statusId ?? undefined,
    p_name: parsed.data.name,
    p_color: parsed.data.color,
  });

  if (error || !data) {
    return {
      error: mapStatusConfigRpcError(
        error?.message ?? "",
        "Não foi possível salvar a coluna de status.",
      ),
    };
  }

  revalidatePath("/ordens-de-servico");
  revalidatePath("/dashboard");
  revalidatePath("/monitoramento");

  return {
    status: {
      id: data.id,
      code: data.code,
      name: data.name,
      color: data.color,
      position: data.position,
      is_final: data.is_final,
      active: data.active,
    },
  };
}

export async function toggleServiceOrderStatusActiveAction(input: {
  statusId: string;
  active: boolean;
}): Promise<{ status?: KanbanStatus; error?: string }> {
  const parsed = toggleServiceOrderStatusActiveSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Parâmetros inválidos." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sessão expirada. Faça login novamente." };

  const { current } = await getBusinessUnitContext();
  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return { error: "Selecione a unidade Assistência Técnica." };
  }

  if (!(await can({ businessUnitId: current.id }, "service_catalog.manage"))) {
    return { error: "Você não possui permissão para gerenciar colunas de O.S." };
  }

  const { data, error } = await supabase.rpc("set_service_order_status_active", {
    p_status_id: parsed.data.statusId,
    p_active: parsed.data.active,
  });

  if (error || !data) {
    return {
      error: mapStatusConfigRpcError(
        error?.message ?? "",
        parsed.data.active
          ? "Não foi possível restaurar a coluna."
          : "Não foi possível ocultar a coluna.",
      ),
    };
  }

  revalidatePath("/ordens-de-servico");
  revalidatePath("/dashboard");
  revalidatePath("/monitoramento");

  return {
    status: {
      id: data.id,
      code: data.code,
      name: data.name,
      color: data.color,
      position: data.position,
      is_final: data.is_final,
      active: data.active,
    },
  };
}

export async function reorderServiceOrderStatusesAction(input: {
  statusIds: string[];
}): Promise<{ statuses?: KanbanStatus[]; error?: string }> {
  const parsed = reorderServiceOrderStatusesSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Ordem de colunas inválida." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sessão expirada. Faça login novamente." };

  const { current } = await getBusinessUnitContext();
  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return { error: "Selecione a unidade Assistência Técnica." };
  }

  if (!(await can({ businessUnitId: current.id }, "service_catalog.manage"))) {
    return { error: "Você não possui permissão para reordenar colunas de O.S." };
  }

  const { error } = await supabase.rpc("reorder_service_order_statuses", {
    p_business_unit_id: current.id,
    p_status_ids: parsed.data.statusIds,
  });

  if (error) {
    return {
      error: mapStatusConfigRpcError(
        error.message,
        "Não foi possível reordenar as colunas.",
      ),
    };
  }

  const { activeStatuses } = await fetchServiceOrderStatuses(supabase, current.id);

  revalidatePath("/ordens-de-servico");

  return {
    statuses: activeStatuses,
  };
}

function normalizeDatetimeSP(raw: string | null | undefined): string | undefined | "INVALID" {
  if (!raw) return undefined;
  const withOffset = /(?:Z|[+-]\d{2}:\d{2})$/i.test(raw) ? raw : `${raw}-03:00`;
  const date = new Date(withOffset);
  if (Number.isNaN(date.getTime())) {
    return "INVALID";
  }
  return date.toISOString();
}

export async function scheduleServiceOrderPickup(input: {
  serviceOrderId: string;
  pickupAt: string | null;
  note?: string;
}): Promise<{ success?: boolean; error?: string }> {
  const parsed = scheduleServiceOrderPickupSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data de agendamento inválida." };
  }

  const { current } = await getBusinessUnitContext();
  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return { error: "Selecione a unidade Assistência Técnica." };
  }

  if (!(await can({ businessUnitId: current.id }, "service_order.update"))) {
    return { error: "Você não possui permissão para agendar retiradas." };
  }

  const normalizedIso = normalizeDatetimeSP(parsed.data.pickupAt);
  if (normalizedIso === "INVALID") {
    return { error: "Horário de retirada inválido." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("schedule_service_order_pickup", {
    p_service_order_id: parsed.data.serviceOrderId,
    p_pickup_at: normalizedIso,
    p_note: parsed.data.note ?? undefined,
  });

  if (error) {
    if (error.message.includes("Acesso negado")) {
      return { error: "Você não possui permissão para agendar retiradas." };
    }
    return { error: "Não foi possível salvar o agendamento de retirada." };
  }

  revalidatePath("/dashboard");
  revalidatePath("/monitoramento");
  revalidatePath("/ordens-de-servico");
  revalidatePath(`/ordens-de-servico/${parsed.data.serviceOrderId}`);
  return { success: true };
}

export async function updateServiceOrderDetails(
  input: Record<string, unknown>,
): Promise<{ success?: boolean; error?: string }> {
  const parsed = updateServiceOrderDetailsSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const { current } = await getBusinessUnitContext();
  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return { error: "Selecione a unidade Assistência Técnica." };
  }

  if (!(await can({ businessUnitId: current.id }, "service_order.update"))) {
    return { error: "Você não possui permissão para editar ordens de serviço." };
  }

  const normalizedEstimatedAt = normalizeDatetimeSP(parsed.data.estimatedDeliveryAt);
  if (normalizedEstimatedAt === "INVALID") {
    return { error: "Previsão de entrega inválida." };
  }

  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_service_order_details", {
    p_service_order_id: d.serviceOrderId,
    p_equipment_name: d.equipmentName,
    p_reported_defect: d.reportedDefect,
    p_brand_name: d.brandName ?? undefined,
    p_model_name: d.modelName ?? undefined,
    p_serial_number: d.serialNumber ?? undefined,
    p_imei: d.imei ?? undefined,
    p_color: d.color ?? undefined,
    p_voltage: d.voltage ?? undefined,
    p_invoice_number: d.invoiceNumber ?? undefined,
    p_accessories: d.accessories ?? undefined,
    p_visible_damage: d.visibleDamage ?? undefined,
    p_general_notes: d.generalNotes ?? undefined,
    p_assigned_technician_id: d.assignedTechnicianId ?? undefined,
    p_estimated_delivery_at: normalizedEstimatedAt,
    p_is_warranty: d.isWarranty,
  });

  if (error) {
    if (error.message.includes("Acesso negado")) {
      return { error: "Você não possui permissão para editar ordens de serviço." };
    }
    if (error.message.includes("Técnico inválido")) {
      return { error: "O técnico selecionado não está ativo nesta organização." };
    }
    if (error.message.includes("Ordem de serviço não encontrada")) {
      return { error: "Ordem de serviço não encontrada." };
    }
    return { error: "Não foi possível salvar os dados da ordem de serviço." };
  }

  revalidatePath("/ordens-de-servico");
  revalidatePath(`/ordens-de-servico/${d.serviceOrderId}`);
  revalidatePath("/dashboard");
  revalidatePath("/monitoramento");
  revalidatePath("/tv");
  return { success: true };
}

const customerSearchQuerySchema = z.string().max(120);

export async function searchServiceOrderCustomers(rawQuery: string): Promise<CustomerOption[]> {
  const parsed = customerSearchQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    return [];
  }

  const { current } = await getBusinessUnitContext();
  if (current?.type !== "TECHNICAL_ASSISTANCE") {
    return [];
  }

  const hasAccess =
    (await can({ businessUnitId: current.id }, "service_order.create")) ||
    (await can({ businessUnitId: current.id }, "customer.view"));
  if (!hasAccess) {
    return [];
  }

  const supabase = await createClient();
  let query = supabase
    .from("customers")
    .select("id,name,document,phone,whatsapp")
    .eq("active", true)
    .is("deleted_at", null);

  const orFilter = buildCustomerSearchOrFilter(parsed.data);
  if (orFilter) {
    query = query.or(orFilter);
  }

  const { data, error } = await query.order("name").limit(30);
  if (error || !data) {
    return [];
  }

  return data;
}

import { describe, expect, it } from "vitest";
import {
  serviceOrderDocumentSchema,
  serviceOrderNoteSchema,
  serviceOrderPartSchema,
  serviceOrderSchema,
  serviceOrderServiceSchema,
  serviceOrderStatusSchema,
  serviceCatalogItemSchema,
  parseInitialServiceOrderItems,
  updateServiceOrderDetailsSchema,
} from "./service-order";

describe('serviceOrderSchema', () => {
  it('aceita a entrada mínima de uma ordem de serviço', () => {
    const result = serviceOrderSchema.safeParse({
      customerId: '11111111-1111-4111-8111-111111111111', equipmentName: 'Smartphone',
      reportedDefect: 'Não liga após queda', isWarranty: false,
    });
    expect(result.success).toBe(true);
  });

  it('rejeita uma descrição de defeito insuficiente', () => {
    const result = serviceOrderSchema.safeParse({
      customerId: '11111111-1111-4111-8111-111111111111', equipmentName: 'Notebook', reportedDefect: 'Ruim',
    });
    expect(result.success).toBe(false);
  });

  it('rejeita códigos de status fora do padrão interno', () => {
    expect(serviceOrderStatusSchema.safeParse({ serviceOrderId: '11111111-1111-4111-8111-111111111111', statusCode: 'cancelado<script>' }).success).toBe(false);
  });

  it('rejeita serviço e peça com quantidade zero', () => {
    const base = { serviceOrderId: '11111111-1111-4111-8111-111111111111', quantity: 0, unitPrice: 10, discount: 0 };
    expect(serviceOrderServiceSchema.safeParse({ ...base, description: 'Troca de tela', warrantyDays: 90 }).success).toBe(false);
    expect(serviceOrderPartSchema.safeParse({ ...base, productId: '22222222-2222-4222-8222-222222222222' }).success).toBe(false);
  });

  it('rejeita formato de impressão não suportado', () => {
    expect(serviceOrderDocumentSchema.safeParse({ serviceOrderId: '11111111-1111-4111-8111-111111111111', type: 'ENTRY', paperFormat: 'A3' }).success).toBe(false);
  });

  it('valida anotação interna exigindo conteúdo mínimo e respeitando limite', () => {
    expect(serviceOrderNoteSchema.safeParse({ serviceOrderId: '11111111-1111-4111-8111-111111111111', note: '  Placa testada na fonte assimétrica  ' }).success).toBe(true);
    expect(serviceOrderNoteSchema.safeParse({ serviceOrderId: '11111111-1111-4111-8111-111111111111', note: ' ' }).success).toBe(false);
    expect(serviceOrderNoteSchema.safeParse({ serviceOrderId: '11111111-1111-4111-8111-111111111111', note: 'a'.repeat(2001) }).success).toBe(false);
  });

  it('valida edição dos dados da entrada da O.S. com técnico, prazo e limpeza de opcionais', () => {
    const valid = updateServiceOrderDetailsSchema.safeParse({
      serviceOrderId: '11111111-1111-4111-8111-111111111111',
      equipmentName: 'iPhone 13',
      brandName: '',
      modelName: 'A2633',
      serialNumber: '',
      imei: '123456789012345',
      color: 'Preto',
      voltage: '',
      invoiceNumber: '',
      accessories: 'Capinha',
      reportedDefect: 'Tela quebrada após queda',
      visibleDamage: '',
      generalNotes: '',
      assignedTechnicianId: '22222222-2222-4222-8222-222222222222',
      estimatedDeliveryAt: '2026-12-10T18:00',
      isWarranty: false,
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.brandName).toBeUndefined();
      expect(valid.data.assignedTechnicianId).toBe('22222222-2222-4222-8222-222222222222');
      expect(valid.data.estimatedDeliveryAt).toBe('2026-12-10T18:00');
    }

    expect(
      updateServiceOrderDetailsSchema.safeParse({
        serviceOrderId: '11111111-1111-4111-8111-111111111111',
        equipmentName: 'A',
        reportedDefect: 'Defeito válido',
        isWarranty: false,
      }).success,
    ).toBe(false);

    expect(
      updateServiceOrderDetailsSchema.safeParse({
        serviceOrderId: '11111111-1111-4111-8111-111111111111',
        equipmentName: 'Notebook',
        reportedDefect: 'Não',
        isWarranty: false,
      }).success,
    ).toBe(false);

    expect(
      updateServiceOrderDetailsSchema.safeParse({
        serviceOrderId: '11111111-1111-4111-8111-111111111111',
        equipmentName: 'Notebook',
        reportedDefect: 'Não liga',
        assignedTechnicianId: 'invalido',
        isWarranty: false,
      }).success,
    ).toBe(false);
  });

  it('valida catálogo de serviços e normaliza tempo estimado zero para null', () => {
    const valid = serviceCatalogItemSchema.safeParse({
      name: 'Troca de conector USB-C',
      description: 'Substituição com solda e limpeza',
      price: '149.90',
      warrantyDays: '90',
      estimatedMinutes: '0',
      active: true,
      position: '10',
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.estimatedMinutes).toBeNull();
      expect(valid.data.price).toBe(149.9);
    }

    expect(
      serviceCatalogItemSchema.safeParse({
        name: 'A',
        price: 50,
        warrantyDays: 90,
      }).success,
    ).toBe(false);

    expect(
      serviceCatalogItemSchema.safeParse({
        name: 'Troca de tela',
        price: -10,
        warrantyDays: 90,
      }).success,
    ).toBe(false);
  });

  it('ignora linhas em branco, valida linhas parciais e impõe limite de 30 itens na abertura da O.S.', () => {
    const emptyOnly = parseInitialServiceOrderItems(
      JSON.stringify([{ serviceId: '', description: '', quantity: '1', unitPrice: '', discount: '0', warrantyDays: '90' }]),
      JSON.stringify([{ productId: '', quantity: '1', unitPrice: '', discount: '0' }]),
    );
    expect('error' in emptyOnly).toBe(false);
    if (!('error' in emptyOnly)) {
      expect(emptyOnly.services).toEqual([]);
      expect(emptyOnly.parts).toEqual([]);
    }

    const partial = parseInitialServiceOrderItems(
      JSON.stringify([{ serviceId: '', description: 'A', quantity: '1', unitPrice: '100', discount: '0', warrantyDays: '90' }]),
      '[]',
    );
    expect('error' in partial).toBe(true);

    const negativePrice = parseInitialServiceOrderItems(
      JSON.stringify([{ serviceId: '', description: 'Limpeza', quantity: '1', unitPrice: '-5', discount: '0', warrantyDays: '90' }]),
      '[]',
    );
    expect('error' in negativePrice).toBe(true);

    const tooMany = parseInitialServiceOrderItems(
      JSON.stringify(
        Array.from({ length: 31 }, (_, i) => ({
          description: `Serviço ${i + 1}`,
          quantity: 1,
          unitPrice: 50,
          discount: 0,
          warrantyDays: 90,
        })),
      ),
      '[]',
    );
    expect('error' in tooMany).toBe(true);
  });
});

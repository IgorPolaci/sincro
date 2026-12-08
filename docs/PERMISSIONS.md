# Permissões

Permissões usam códigos estáveis (`customer.view`, `sale.create`, `receipt.view`, etc.). Papéis são por organização e usuários podem possuir múltiplos papéis. `ADMIN` recebe todas as permissões no provisionamento; demais matrizes devem ser aprovadas pelo responsável do negócio.

## Recibos de venda (Assistência Técnica)

- `receipt.view`: visualizar, buscar, imprimir e registrar reimpressões de recibos.
- `receipt.create`: emitir novos recibos de venda (`/recibos/novo`).
- `receipt.cancel`: cancelar recibos emitidos (mantendo registro imutável com motivo e auditoria).

### Matriz padrão por perfil de sistema
- **ADMIN**: `receipt.view`, `receipt.create`, `receipt.cancel` (todas).
- **ATENDENTE**: `receipt.view`, `receipt.create`.
- **TECNICO**: nenhuma permissão de recibos.

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  Archive,
  ArchiveRestore,
  Building2,
  Pencil,
  Power,
  Search,
  ShieldCheck,
  Store,
  UserCheck,
  UserX,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { OPERATIONAL_ROLE_LABELS } from "@/lib/permission-catalog";
import { formatDate } from "@/lib/utils";
import { archiveUserAction, setUserActiveAction } from "./actions";
import type { BusinessUnitOption, OrganizationUser } from "./queries";

type StatusFilter = "ALL" | "ACTIVE" | "INACTIVE" | "ARCHIVED";

export function UsersTable({
  users,
  units,
  currentProfileId,
  initialBanner,
}: {
  users: OrganizationUser[];
  units: BusinessUnitOption[];
  currentProfileId: string;
  initialBanner?: string;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [storeFilter, setStoreFilter] = useState<string>("ALL");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(
    initialBanner ? { type: "success", message: initialBanner } : null,
  );
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return users.filter((user) => {
      if (statusFilter === "ARCHIVED" && !user.deletedAt) return false;
      if (statusFilter === "ACTIVE" && (user.deletedAt !== null || !user.active)) return false;
      if (statusFilter === "INACTIVE" && (user.deletedAt !== null || user.active)) return false;
      if (statusFilter === "ALL" && user.deletedAt !== null) return false;

      if (storeFilter === "NONE" && user.storeAccesses.length > 0) return false;
      if (
        storeFilter !== "ALL" &&
        storeFilter !== "NONE" &&
        !user.storeAccesses.some((access) => access.businessUnitId === storeFilter)
      ) {
        return false;
      }

      if (!query) return true;
      return (
        user.name.toLowerCase().includes(query) ||
        user.email.toLowerCase().includes(query) ||
        user.phone.toLowerCase().includes(query) ||
        user.storeAccesses.some((access) => access.businessUnitName.toLowerCase().includes(query))
      );
    });
  }, [users, search, statusFilter, storeFilter]);

  function handleToggleActive(user: OrganizationUser) {
    const nextActive = !user.active;
    const confirmation = nextActive
      ? `Deseja reativar a conta inteira de ${user.name} na organização?`
      : `Deseja inativar a conta inteira de ${user.name}? Isso bloqueia o login em todas as lojas. Para remover apenas uma loja, use Editar acessos.`;

    if (!window.confirm(confirmation)) {
      return;
    }

    setPendingUserId(user.id);
    setFeedback(null);
    startTransition(async () => {
      const result = await setUserActiveAction(user.id, nextActive);
      setPendingUserId(null);
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        return;
      }
      setFeedback({
        type: "success",
        message: nextActive
          ? `${user.name} foi reativado na organização.`
          : `${user.name} foi inativado na organização e teve o login bloqueado.`,
      });
      router.refresh();
    });
  }

  function handleArchive(user: OrganizationUser) {
    const archiving = user.deletedAt === null;
    const confirmation = archiving
      ? `Arquivar a conta de ${user.name} bloqueia o acesso inteiro à organização mantendo todo o histórico. Para revogar só uma loja, use Editar acessos. Continuar?`
      : `Deseja restaurar a conta de ${user.name} na organização?`;

    if (!window.confirm(confirmation)) {
      return;
    }

    setPendingUserId(user.id);
    setFeedback(null);
    startTransition(async () => {
      const result = await archiveUserAction(user.id, archiving);
      setPendingUserId(null);
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        return;
      }
      setFeedback({
        type: "success",
        message: archiving
          ? `${user.name} foi arquivado na organização sem perda de histórico.`
          : `${user.name} foi restaurado na organização.`,
      });
      router.refresh();
    });
  }

  const archivedCount = users.filter((u) => u.deletedAt !== null).length;

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          role="alert"
          className={
            feedback.type === "error"
              ? "rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200"
              : "rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200"
          }
        >
          {feedback.message}
        </div>
      )}

      <Card className="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar por nome, e-mail, telefone ou loja..."
              aria-label="Buscar usuários"
              className="border-border bg-surface-elevated text-foreground focus:border-primary h-10 w-full rounded-lg border pr-3 pl-9 text-sm focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <Store className="h-3.5 w-3.5 text-slate-400" />
              <span className="sr-only">Filtrar por loja</span>
              <select
                value={storeFilter}
                onChange={(event) => setStoreFilter(event.target.value)}
                aria-label="Filtrar por loja"
                className="border-border bg-surface-elevated text-foreground focus:border-primary h-9 rounded-lg border px-2.5 text-xs font-medium focus:outline-none"
              >
                <option value="ALL">Todas as lojas</option>
                {units.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.name}
                  </option>
                ))}
                <option value="NONE">Sem lojas liberadas</option>
              </select>
            </label>

            {(
              [
                ["ALL", "Ativos e inativos"],
                ["ACTIVE", "Ativos"],
                ["INACTIVE", "Inativos"],
                ["ARCHIVED", `Arquivados (${archivedCount})`],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setStatusFilter(value)}
                className={
                  statusFilter === value
                    ? "bg-primary rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
                    : "border-border bg-surface-elevated text-muted hover:text-foreground rounded-lg border px-3 py-1.5 text-xs font-medium"
                }
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <p className="text-muted mt-3 text-[11px]">
          Inativar ou arquivar bloqueia a conta inteira em toda a organização. Para remover apenas uma loja, edite os
          vínculos do colaborador.
        </p>
      </Card>

      <Card className="overflow-hidden">
        {filteredUsers.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-400">
            Nenhum usuário encontrado com os filtros aplicados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="border-b border-white/10 bg-white/[0.02] text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-semibold">Colaborador</th>
                  <th className="px-4 py-3 font-semibold">Conta / Escopo global</th>
                  <th className="px-4 py-3 font-semibold">Lojas liberadas</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Último acesso</th>
                  <th className="px-4 py-3 text-right font-semibold">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8">
                {filteredUsers.map((user) => {
                  const isSelf = user.id === currentProfileId;
                  const isArchived = user.deletedAt !== null;
                  const rowBusy = isPending && pendingUserId === user.id;

                  return (
                    <tr key={user.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-white">{user.name}</span>
                          {isSelf && (
                            <span className="border-primary/40 bg-primary/10 text-primary rounded-full border px-2 py-0.5 text-[10px] font-semibold">
                              Você
                            </span>
                          )}
                        </div>
                        <p className="text-muted text-xs">{user.email}</p>
                        {user.phone && <p className="text-muted text-[11px]">{user.phone}</p>}
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-col gap-1">
                          {user.isOrgAdmin ? (
                            <span className="inline-flex w-fit items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-xs font-semibold text-amber-200">
                              <ShieldCheck className="h-3.5 w-3.5" />
                              Admin da organização
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">Colaborador padrão</span>
                          )}
                          {user.mustChangePassword && (
                            <span className="w-fit rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                              Trocar senha no próximo acesso
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        {user.storeAccesses.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {user.storeAccesses.map((access) => {
                              const roleLabel =
                                OPERATIONAL_ROLE_LABELS[access.roleCode as keyof typeof OPERATIONAL_ROLE_LABELS] ??
                                access.roleCode;
                              return (
                                <span
                                  key={access.businessUnitId}
                                  className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-xs text-slate-200"
                                >
                                  <Building2 className="h-3 w-3 text-slate-400" />
                                  <span>{access.businessUnitName}</span>
                                  <span className="text-slate-400">· {roleLabel}</span>
                                </span>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="inline-flex items-center rounded-md border border-white/10 bg-white/[0.03] px-2 py-0.5 text-xs text-slate-400">
                            Sem lojas liberadas
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        {isArchived ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-slate-500/40 bg-slate-500/15 px-2.5 py-0.5 text-xs font-semibold text-slate-300">
                            <Archive className="h-3 w-3" />
                            Arquivado
                          </span>
                        ) : user.active ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                            <UserCheck className="h-3 w-3" />
                            Ativo
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-2.5 py-0.5 text-xs font-semibold text-red-300">
                            <UserX className="h-3 w-3" />
                            Inativo
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top text-xs text-slate-400">
                        {user.lastSignInAt ? formatDate(user.lastSignInAt) : "Nunca acessou"}
                      </td>

                      <td className="px-4 py-3.5 text-right align-top">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <Link
                            href={`/admin/usuarios/${user.id}`}
                            className="border-border bg-surface-elevated hover:border-primary/50 hover:text-primary inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-slate-200 transition"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Editar acessos
                          </Link>

                          {!isArchived && !isSelf && (
                            <button
                              type="button"
                              disabled={rowBusy}
                              onClick={() => handleToggleActive(user)}
                              title={
                                user.active
                                  ? "Inativar conta inteira na organização"
                                  : "Reativar conta na organização"
                              }
                              className="border-border bg-surface-elevated inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-50"
                            >
                              <Power className="h-3.5 w-3.5" />
                              {user.active ? "Inativar conta" : "Reativar"}
                            </button>
                          )}

                          {!isSelf && (
                            <button
                              type="button"
                              disabled={rowBusy}
                              onClick={() => handleArchive(user)}
                              title={
                                isArchived
                                  ? "Restaurar conta na organização"
                                  : "Arquivar conta inteira preservando histórico"
                              }
                              className="border-border bg-surface-elevated inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-red-500/50 hover:text-red-300 disabled:opacity-50"
                            >
                              {isArchived ? (
                                <>
                                  <ArchiveRestore className="h-3.5 w-3.5" />
                                  Restaurar
                                </>
                              ) : (
                                <>
                                  <Archive className="h-3.5 w-3.5" />
                                  Arquivar
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { Archive, KeyRound, Pencil, Power, RotateCcw, Search, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { Input } from "@/components/ui/input";
import type { BusinessUnit } from "@/lib/business-units";
import { ROLE_LABELS, SYSTEM_ROLE_CODES } from "@/lib/permission-catalog";
import { formatDate } from "@/lib/utils";
import { archiveUserAction, setUserActiveAction } from "./actions";
import { PasswordDialog } from "./password-dialog";
import type { OrganizationUserSummary } from "./queries";

type UsersTableProps = {
  users: OrganizationUserSummary[];
  units: BusinessUnit[];
  currentProfileId: string;
  initialBanner?: string;
};

type TabMode = "regular" | "archived";
type StatusFilter = "ALL" | "ACTIVE" | "INACTIVE";

export function UsersTable({ users, units, currentProfileId, initialBanner }: UsersTableProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [tab, setTab] = useState<TabMode>("regular");
  const [passwordTarget, setPasswordTarget] = useState<{ id: string; name: string } | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<{ id: string; name: string } | null>(null);
  const [feedback, setFeedback] = useState<{ type: "error" | "success"; message: string } | null>(
    initialBanner ? { type: "success", message: initialBanner } : null,
  );
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!archiveTarget) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setArchiveTarget(null);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [archiveTarget]);

  const unitNameById = useMemo(() => new Map(units.map((unit) => [unit.id, unit.name])), [units]);

  const regularCount = useMemo(() => users.filter((u) => !u.deletedAt).length, [users]);
  const archivedCount = useMemo(() => users.filter((u) => Boolean(u.deletedAt)).length, [users]);

  const filteredUsers = useMemo(() => {
    const term = search.trim().toLowerCase();
    return users.filter((user) => {
      const isArchived = Boolean(user.deletedAt);
      if (tab === "archived" && !isArchived) return false;
      if (tab === "regular" && isArchived) return false;

      if (tab === "regular") {
        if (statusFilter === "ACTIVE" && !user.active) return false;
        if (statusFilter === "INACTIVE" && user.active) return false;
      }

      if (roleFilter !== "ALL" && user.roleCode !== roleFilter) return false;

      if (term) {
        const matchesName = user.name.toLowerCase().includes(term);
        const matchesEmail = user.email.toLowerCase().includes(term);
        if (!matchesName && !matchesEmail) return false;
      }

      return true;
    });
  }, [users, tab, statusFilter, roleFilter, search]);

  function formatUnitsLabel(user: OrganizationUserSummary): string {
    if (user.hasAllUnits || user.unitIds.length >= units.length) {
      return "Todos os ambientes";
    }
    return user.unitIds.map((id) => unitNameById.get(id) ?? "Ambiente").join(", ");
  }

  function handleToggleActive(user: OrganizationUserSummary) {
    setFeedback(null);
    startTransition(async () => {
      const result = await setUserActiveAction(user.id, !user.active);
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        return;
      }
      setFeedback({
        type: "success",
        message: user.active ? `${user.name} foi inativado.` : `${user.name} foi reativado.`,
      });
      router.refresh();
    });
  }

  function handleConfirmArchive() {
    if (!archiveTarget) return;
    const target = archiveTarget;
    setFeedback(null);
    startTransition(async () => {
      const result = await archiveUserAction(target.id, true);
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        setArchiveTarget(null);
        return;
      }
      setArchiveTarget(null);
      setFeedback({
        type: "success",
        message: `${target.name} foi arquivado. O acesso foi bloqueado e o histórico preservado.`,
      });
      router.refresh();
    });
  }

  function handleRestore(user: OrganizationUserSummary) {
    setFeedback(null);
    startTransition(async () => {
      const result = await archiveUserAction(user.id, false);
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        return;
      }
      setFeedback({ type: "success", message: `${user.name} foi restaurado.` });
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.type === "error"
              ? "border-red-500/40 bg-red-500/10 text-red-400"
              : "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
          }`}
        >
          {feedback.message}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Visualização de usuários">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "regular"}
          onClick={() => setTab("regular")}
          className={`rounded-lg border px-4 py-2 text-sm font-semibold transition ${
            tab === "regular"
              ? "border-primary bg-primary/15 text-foreground"
              : "bg-card text-muted hover:text-foreground"
          }`}
        >
          Ativos e inativos ({regularCount})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "archived"}
          onClick={() => setTab("archived")}
          className={`rounded-lg border px-4 py-2 text-sm font-semibold transition ${
            tab === "archived"
              ? "border-primary bg-primary/15 text-foreground"
              : "bg-card text-muted hover:text-foreground"
          }`}
        >
          Arquivados ({archivedCount})
        </button>
      </div>

      <Card className="p-4">
        <div className="grid gap-3 md:grid-cols-[1fr_200px_180px]">
          <div className="relative">
            <Search className="text-muted pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar por nome ou e-mail…"
              aria-label="Buscar usuário por nome ou e-mail"
              className="pl-9"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(event) => setRoleFilter(event.target.value)}
            aria-label="Filtrar por perfil"
            className="h-10 rounded-lg border px-3 text-sm outline-none"
          >
            <option value="ALL">Todos os perfis</option>
            {SYSTEM_ROLE_CODES.map((code) => (
              <option key={code} value={code}>
                {ROLE_LABELS[code]}
              </option>
            ))}
          </select>

          {tab === "regular" ? (
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
              aria-label="Filtrar por status"
              className="h-10 rounded-lg border px-3 text-sm outline-none"
            >
              <option value="ALL">Todos os status</option>
              <option value="ACTIVE">Somente ativos</option>
              <option value="INACTIVE">Somente inativos</option>
            </select>
          ) : (
            <div className="text-muted flex items-center text-xs">Exibindo contas arquivadas</div>
          )}
        </div>
      </Card>

      <Card>
        {filteredUsers.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-muted border-b text-left text-xs uppercase">
                <tr>
                  <th className="px-5 py-3">Usuário</th>
                  <th className="px-5 py-3">Perfil</th>
                  <th className="px-5 py-3">Ambientes</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Último acesso</th>
                  <th className="px-5 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredUsers.map((user) => {
                  const isSelf = user.id === currentProfileId;
                  const isArchived = Boolean(user.deletedAt);
                  const statusTone = isArchived ? "danger" : user.active ? "success" : "warning";
                  const statusLabel = isArchived ? "Arquivado" : user.active ? "Ativo" : "Inativo";

                  return (
                    <tr key={user.id} className="align-middle">
                      <td className="px-5 py-4">
                        <p className="text-foreground font-semibold">
                          {user.name}
                          {isSelf && <span className="text-muted ml-2 text-xs font-normal">(você)</span>}
                        </p>
                        <p className="text-muted text-xs">{user.email}</p>
                        {user.mustChangePassword && !isArchived && (
                          <p className="mt-1 text-[11px] font-medium text-amber-400">
                            Troca de senha pendente
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        <Badge tone="neutral">{user.roleLabel}</Badge>
                      </td>
                      <td className="text-muted px-5 py-4 text-xs">{formatUnitsLabel(user)}</td>
                      <td className="px-5 py-4">
                        <Badge tone={statusTone}>{statusLabel}</Badge>
                      </td>
                      <td className="text-muted px-5 py-4 text-xs">
                        {user.lastSignInAt ? formatDate(user.lastSignInAt) : "Nunca acessou"}
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {!isArchived ? (
                            <>
                              <Link
                                href={`/configuracoes/usuarios/${user.id}`}
                                className="bg-card hover:bg-accent/40 inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Editar
                              </Link>
                              <Button
                                type="button"
                                variant="secondary"
                                className="h-8 px-2.5 text-xs"
                                onClick={() => setPasswordTarget({ id: user.id, name: user.name })}
                                disabled={isPending}
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                                Trocar senha
                              </Button>
                              {!isSelf && (
                                <>
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    className="h-8 px-2.5 text-xs"
                                    onClick={() => handleToggleActive(user)}
                                    disabled={isPending}
                                  >
                                    <Power className="h-3.5 w-3.5" />
                                    {user.active ? "Inativar" : "Ativar"}
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    className="h-8 px-2.5 text-xs text-red-400"
                                    onClick={() => setArchiveTarget({ id: user.id, name: user.name })}
                                    disabled={isPending}
                                  >
                                    <Archive className="h-3.5 w-3.5" />
                                    Arquivar
                                  </Button>
                                </>
                              )}
                            </>
                          ) : (
                            <Button
                              type="button"
                              variant="secondary"
                              className="h-8 px-3 text-xs"
                              onClick={() => handleRestore(user)}
                              disabled={isPending}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Restaurar
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title={tab === "archived" ? "Nenhum usuário arquivado" : "Nenhum usuário encontrado"}
            description={
              tab === "archived"
                ? "Usuários arquivados preservam histórico e podem ser restaurados aqui."
                : "Ajuste os filtros ou cadastre um novo usuário para a equipe."
            }
          />
        )}
      </Card>

      {passwordTarget && (
        <PasswordDialog
          open={Boolean(passwordTarget)}
          profileId={passwordTarget.id}
          userName={passwordTarget.name}
          onClose={() => setPasswordTarget(null)}
          onSuccess={(message) => {
            setFeedback({ type: "success", message });
            router.refresh();
          }}
        />
      )}

      {archiveTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          role="presentation"
          onClick={() => setArchiveTarget(null)}
        >
          <Card
            role="dialog"
            aria-modal="true"
            aria-labelledby="archive-dialog-title"
            className="w-full max-w-md p-6"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-500/15 text-red-400">
                <ShieldAlert className="h-5 w-5" />
              </span>
              <div>
                <h2 id="archive-dialog-title" className="text-foreground text-lg font-semibold">
                  Arquivar {archiveTarget.name}?
                </h2>
                <p className="text-muted mt-2 text-sm">
                  Ao confirmar, o usuário perde o acesso e o histórico é preservado. Essa operação pode ser revertida na
                  aba Arquivados.
                </p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2 border-t pt-4">
              <Button type="button" variant="secondary" onClick={() => setArchiveTarget(null)} disabled={isPending}>
                Cancelar
              </Button>
              <Button type="button" variant="danger" onClick={handleConfirmArchive} disabled={isPending}>
                {isPending ? "Arquivando…" : "Confirmar arquivamento"}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  Building2,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Save,
  ShieldAlert,
  ShieldCheck,
  Store,
  Wrench,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import {
  OPERATIONAL_ROLE_LABELS,
  getAvailableRolesForUnit,
  getDefaultPermissionsForStoreRole,
  type AnyOperationalRoleCode,
  type Permission,
} from "@/lib/permission-catalog";
import { changeUserPasswordAction, createUserAction, updateUserAction } from "./actions";
import { PermissionMatrix } from "./permission-matrix";
import type { BusinessUnitOption, OrganizationUser } from "./queries";
import { computeStorePermissionOverrides } from "./schema";

interface StoreDraftState {
  enabled: boolean;
  expanded: boolean;
  roleCode: string;
  effective: Set<Permission>;
}

function buildInitialStoreDrafts(
  units: BusinessUnitOption[],
  user?: OrganizationUser,
): Record<string, StoreDraftState> {
  const existingByUnit = new Map(user?.storeAccesses.map((access) => [access.businessUnitId, access]) ?? []);
  const drafts: Record<string, StoreDraftState> = {};

  for (const unit of units) {
    const existing = existingByUnit.get(unit.id);
    if (existing) {
      const defaults = getDefaultPermissionsForStoreRole(existing.roleCode, unit.type);
      const effective = new Set<Permission>(defaults);
      for (const [code, granted] of Object.entries(existing.overrides)) {
        if (granted === true) effective.add(code as Permission);
        if (granted === false) effective.delete(code as Permission);
      }

      drafts[unit.id] = {
        enabled: true,
        expanded: true,
        roleCode: existing.roleCode,
        effective,
      };
    } else {
      const defaultRole = "ATENDENTE";
      drafts[unit.id] = {
        enabled: false,
        expanded: false,
        roleCode: defaultRole,
        effective: new Set(getDefaultPermissionsForStoreRole(defaultRole, unit.type)),
      };
    }
  }

  return drafts;
}

export function UserForm({
  mode,
  units,
  user,
  isSelf = false,
}: {
  mode: "create" | "edit";
  units: BusinessUnitOption[];
  user?: OrganizationUser;
  isSelf?: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [password, setPassword] = useState("");
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [isOrgAdmin, setIsOrgAdmin] = useState(user?.isOrgAdmin ?? false);
  const [storeDrafts, setStoreDrafts] = useState<Record<string, StoreDraftState>>(() =>
    buildInitialStoreDrafts(units, user),
  );

  const [newPassword, setNewPassword] = useState("");
  const [resetMustChange, setResetMustChange] = useState(true);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [passwordFeedback, setPasswordFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const [isSaving, startSaving] = useTransition();
  const [isChangingPassword, startChangingPassword] = useTransition();

  const initialEnabledUnitIds = new Set(user?.storeAccesses.map((access) => access.businessUnitId) ?? []);

  function updateStoreDraft(unitId: string, updater: (prev: StoreDraftState) => StoreDraftState) {
    setStoreDrafts((prev) => {
      const current = prev[unitId];
      if (!current) return prev;
      return { ...prev, [unitId]: updater(current) };
    });
  }

  function handleToggleStoreEnabled(unit: BusinessUnitOption, enabled: boolean) {
    updateStoreDraft(unit.id, (prev) => ({
      ...prev,
      enabled,
      expanded: enabled ? true : prev.expanded,
    }));
  }

  function handleChangeStoreRole(unit: BusinessUnitOption, nextRole: string) {
    updateStoreDraft(unit.id, (prev) => ({
      ...prev,
      roleCode: nextRole,
      effective: new Set(getDefaultPermissionsForStoreRole(nextRole, unit.type)),
    }));
  }

  function handleTogglePermission(unit: BusinessUnitOption, code: Permission) {
    updateStoreDraft(unit.id, (prev) => {
      const next = new Set(prev.effective);
      if (next.has(code)) {
        next.delete(code);
      } else {
        next.add(code);
      }
      return { ...prev, effective: next };
    });
  }

  function handleToggleModule(unit: BusinessUnitOption, codes: readonly Permission[], granted: boolean) {
    updateStoreDraft(unit.id, (prev) => {
      const next = new Set(prev.effective);
      for (const code of codes) {
        if (granted) next.add(code);
        else next.delete(code);
      }
      return { ...prev, effective: next };
    });
  }

  function handleResetStoreDefaults(unit: BusinessUnitOption) {
    updateStoreDraft(unit.id, (prev) => ({
      ...prev,
      effective: new Set(getDefaultPermissionsForStoreRole(prev.roleCode, unit.type)),
    }));
  }

  function buildStoreAccessPayload() {
    const accesses = [];
    for (const unit of units) {
      const draft = storeDrafts[unit.id];
      if (!draft?.enabled) continue;
      accesses.push({
        businessUnitId: unit.id,
        roleCode: draft.roleCode as AnyOperationalRoleCode,
        overrides: computeStorePermissionOverrides(draft.roleCode, unit.type, draft.effective),
      });
    }
    return accesses;
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);

    const storeAccesses = buildStoreAccessPayload();

    startSaving(async () => {
      if (mode === "create") {
        const result = await createUserAction({
          name,
          email,
          phone,
          isOrgAdmin,
          storeAccesses,
          password,
          mustChangePassword,
        });

        if (!result.ok) {
          setFeedback({ type: "error", message: result.error });
          return;
        }

        router.push("/admin/usuarios?status=criado");
        router.refresh();
        return;
      }

      if (!user) return;
      const result = await updateUserAction({
        profileId: user.id,
        name,
        email,
        phone,
        isOrgAdmin,
        storeAccesses,
      });

      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        return;
      }

      setFeedback({
        type: "success",
        message: "Dados da conta e acessos por loja atualizados com sucesso.",
      });
      router.refresh();
    });
  }

  function handlePasswordSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!user) return;
    setPasswordFeedback(null);

    startChangingPassword(async () => {
      const result = await changeUserPasswordAction({
        profileId: user.id,
        password: newPassword,
        mustChangePassword: resetMustChange,
      });

      if (!result.ok) {
        setPasswordFeedback({ type: "error", message: result.error });
        return;
      }

      setNewPassword("");
      setPasswordFeedback({
        type: "success",
        message: "Nova senha definida com sucesso.",
      });
      router.refresh();
    });
  }

  const enabledStoresCount = units.filter((unit) => storeDrafts[unit.id]?.enabled).length;

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="space-y-6">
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

        <Card className="space-y-5 p-6">
          <div>
            <h2 className="text-lg font-semibold text-white">Dados da conta na organização</h2>
            <p className="text-muted text-xs">
              Cada colaborador possui um único login na organização e pode receber acessos distintos em cada loja.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1.5 text-sm">
              <span className="font-medium text-slate-200">Nome completo *</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ex.: Maria Oliveira"
                className="border-border bg-surface-elevated text-foreground focus:border-primary h-10 w-full rounded-lg border px-3 text-sm focus:outline-none"
              />
            </label>

            <label className="space-y-1.5 text-sm">
              <span className="font-medium text-slate-200">E-mail de acesso *</span>
              <input
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="colaborador@empresa.com.br"
                className="border-border bg-surface-elevated text-foreground focus:border-primary h-10 w-full rounded-lg border px-3 text-sm focus:outline-none"
              />
            </label>

            <label className="space-y-1.5 text-sm">
              <span className="font-medium text-slate-200">Telefone / WhatsApp</span>
              <input
                type="tel"
                maxLength={40}
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="(11) 99999-9999"
                className="border-border bg-surface-elevated text-foreground focus:border-primary h-10 w-full rounded-lg border px-3 text-sm focus:outline-none"
              />
            </label>

            {mode === "create" && (
              <div className="space-y-2">
                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium text-slate-200">Senha inicial *</span>
                  <input
                    type="password"
                    required
                    minLength={10}
                    maxLength={128}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Mínimo 10 caracteres (letras e números)"
                    className="border-border bg-surface-elevated text-foreground focus:border-primary h-10 w-full rounded-lg border px-3 text-sm focus:outline-none"
                  />
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={mustChangePassword}
                    onChange={(event) => setMustChangePassword(event.target.checked)}
                    className="accent-primary h-3.5 w-3.5 rounded"
                  />
                  Exigir troca da senha no primeiro acesso
                </label>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={isOrgAdmin}
                disabled={isSelf}
                onChange={(event) => setIsOrgAdmin(event.target.checked)}
                className="accent-primary mt-0.5 h-4 w-4 rounded"
              />
              <span className="space-y-1">
                <span className="flex items-center gap-2 text-sm font-semibold text-white">
                  <ShieldCheck className="h-4 w-4 text-amber-400" />
                  Administrador da organização
                </span>
                <span className="block text-xs text-slate-400">
                  Permite acessar a gestão central de usuários e permissões sem loja ativa. Perfis operacionais de
                  loja nunca concedem administração global.
                </span>
                {isSelf && (
                  <span className="block text-xs text-amber-300">
                    Você não pode remover o próprio papel de administrador da organização.
                  </span>
                )}
              </span>
            </label>
          </div>
        </Card>

        <Card className="space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-white">Acessos por loja</h2>
              <p className="text-muted text-xs">
                Habilite somente as lojas em que o colaborador pode atuar. Desmarcar uma loja revoga apenas aquele
                vínculo, sem inativar a conta inteira.
              </p>
            </div>
            <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-semibold text-slate-200">
              {enabledStoresCount} {enabledStoresCount === 1 ? "loja liberada" : "lojas liberadas"}
            </span>
          </div>

          <div className="space-y-4">
            {units.map((unit) => {
              const draft = storeDrafts[unit.id];
              if (!draft) return null;

              const availableRoles = getAvailableRolesForUnit(unit.type);
              const roleOptions = availableRoles.includes(draft.roleCode as (typeof availableRoles)[number])
                ? availableRoles
                : [draft.roleCode, ...availableRoles];

              const wasPreviouslyEnabled = mode === "edit" && initialEnabledUnitIds.has(unit.id);
              const isBeingRevoked = wasPreviouslyEnabled && !draft.enabled;

              return (
                <section
                  key={unit.id}
                  data-testid={`store-access-${unit.id}`}
                  className={`rounded-2xl border p-4 transition ${
                    draft.enabled
                      ? "border-primary/40 bg-[#0d1424]"
                      : "border-white/10 bg-white/[0.02]"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span
                        className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${
                          unit.type === "STORE_DELIVERY"
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                            : "border-primary/30 bg-primary/10 text-primary"
                        }`}
                      >
                        {unit.type === "STORE_DELIVERY" ? (
                          <Store className="h-5 w-5" />
                        ) : (
                          <Wrench className="h-5 w-5" />
                        )}
                      </span>
                      <div>
                        <h3 className="flex items-center gap-2 text-base font-semibold text-white">
                          <Building2 className="h-4 w-4 text-slate-400" />
                          {unit.name}
                        </h3>
                        <p className="text-muted text-xs">
                          {unit.type === "STORE_DELIVERY" ? "Loja e Delivery" : "Assistência Técnica"}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white">
                        <input
                          type="checkbox"
                          checked={draft.enabled}
                          onChange={(event) => handleToggleStoreEnabled(unit, event.target.checked)}
                          aria-label={`Liberar acesso em ${unit.name}`}
                          className="accent-primary h-4 w-4 rounded"
                        />
                        Liberar acesso
                      </label>

                      {draft.enabled && (
                        <button
                          type="button"
                          onClick={() =>
                            updateStoreDraft(unit.id, (prev) => ({ ...prev, expanded: !prev.expanded }))
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/5"
                        >
                          {draft.expanded ? (
                            <>
                              Recolher
                              <ChevronUp className="h-3.5 w-3.5" />
                            </>
                          ) : (
                            <>
                              Configurar módulos
                              <ChevronDown className="h-3.5 w-3.5" />
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {isBeingRevoked && (
                    <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                      <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
                      <span>
                        O acesso a {unit.name} será revogado ao salvar. O histórico e o acesso às demais lojas serão
                        preservados.
                      </span>
                    </div>
                  )}

                  {draft.enabled && draft.expanded && (
                    <div className="mt-4 space-y-4 border-t border-white/10 pt-4">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <label className="space-y-1 text-sm sm:min-w-64">
                          <span className="block text-xs font-semibold text-slate-300">
                            Perfil operacional em {unit.name}
                          </span>
                          <select
                            value={draft.roleCode}
                            onChange={(event) => handleChangeStoreRole(unit, event.target.value)}
                            aria-label={`Perfil operacional em ${unit.name}`}
                            className="border-border bg-surface-elevated text-foreground focus:border-primary h-10 w-full rounded-lg border px-3 text-sm focus:outline-none"
                          >
                            {roleOptions.map((code) => (
                              <option key={code} value={code}>
                                {OPERATIONAL_ROLE_LABELS[code as AnyOperationalRoleCode] ?? code}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <PermissionMatrix
                        unitId={unit.id}
                        unitType={unit.type}
                        roleCode={draft.roleCode}
                        effectivePermissions={draft.effective}
                        isOrgAdmin={isOrgAdmin}
                        disabled={isSaving}
                        onTogglePermission={(code) => handleTogglePermission(unit, code)}
                        onToggleModule={(codes, granted) => handleToggleModule(unit, codes, granted)}
                        onResetDefaults={() => handleResetStoreDefaults(unit)}
                      />
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </Card>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <Link
            href="/admin/usuarios"
            className="border-border bg-surface-elevated hover:text-white inline-flex h-10 items-center rounded-lg border px-4 text-sm font-medium text-slate-300"
          >
            Voltar à lista
          </Link>
          <button
            type="submit"
            disabled={isSaving}
            className="bg-primary hover:bg-primary-dark inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg px-5 text-sm font-semibold text-white transition disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {isSaving ? "Salvando..." : mode === "create" ? "Cadastrar usuário" : "Salvar alterações"}
          </button>
        </div>
      </form>

      {mode === "edit" && user && (
        <Card className="p-6">
          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="text-primary h-5 w-5" />
              <div>
                <h3 className="text-base font-semibold text-white">Redefinir senha</h3>
                <p className="text-muted text-xs">
                  Define uma nova senha temporária ou definitiva para {user.name}.
                </p>
              </div>
            </div>

            {passwordFeedback && (
              <div
                role="alert"
                className={
                  passwordFeedback.type === "error"
                    ? "rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-sm text-red-200"
                    : "rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-200"
                }
              >
                {passwordFeedback.message}
              </div>
            )}

            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <label className="flex-1 space-y-1.5 text-sm">
                <span className="font-medium text-slate-200">Nova senha</span>
                <input
                  type="password"
                  required
                  minLength={10}
                  maxLength={128}
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  placeholder="Mínimo 10 caracteres com letras e números"
                  className="border-border bg-surface-elevated text-foreground focus:border-primary h-10 w-full rounded-lg border px-3 text-sm focus:outline-none"
                />
              </label>

              <button
                type="submit"
                disabled={isChangingPassword}
                className="border-border bg-surface-elevated hover:border-primary/50 hover:text-primary inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border px-4 text-sm font-semibold text-white transition disabled:opacity-50"
              >
                {isChangingPassword ? "Atualizando..." : "Atualizar senha"}
              </button>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={resetMustChange}
                onChange={(event) => setResetMustChange(event.target.checked)}
                className="accent-primary h-3.5 w-3.5 rounded"
              />
              Obrigar troca da senha no próximo login
            </label>
          </form>
        </Card>
      )}
    </div>
  );
}

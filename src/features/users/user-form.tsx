"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Check, Copy, Eye, EyeOff, KeyRound, RefreshCw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { BusinessUnit } from "@/lib/business-units";
import {
  ROLE_DEFAULT_PERMISSIONS,
  ROLE_LABELS,
  SYSTEM_ROLE_CODES,
  computeEffectivePermissions,
  type Permission,
  type SystemRoleCode,
} from "@/lib/permission-catalog";
import { createUserAction, updateUserAction } from "./actions";
import { PasswordDialog } from "./password-dialog";
import { PermissionMatrix } from "./permission-matrix";
import type { OrganizationUserDetail } from "./queries";
import {
  computePermissionOverrides,
  createUserSchema,
  generateStrongPassword,
  updateUserSchema,
} from "./schema";

type UserFormProps = {
  mode: "create" | "edit";
  units: BusinessUnit[];
  user?: OrganizationUserDetail;
  isSelf?: boolean;
};

function resolveInitialRole(roleCode?: string): SystemRoleCode {
  if (roleCode === "ADMIN" || roleCode === "ATENDENTE" || roleCode === "TECNICO") {
    return roleCode;
  }
  return "ATENDENTE";
}

export function UserForm({ mode, units, user, isSelf = false }: UserFormProps) {
  const router = useRouter();
  const initialRole = resolveInitialRole(user?.roleCode);

  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [roleCode, setRoleCode] = useState<SystemRoleCode>(initialRole);
  const [selectedUnitIds, setSelectedUnitIds] = useState<string[]>(() =>
    user ? user.unitIds : units.map((unit) => unit.id),
  );
  const [effectivePermissions, setEffectivePermissions] = useState<Permission[]>(() =>
    computeEffectivePermissions({
      roleCode: initialRole,
      overrides: user?.overrides ?? [],
    }),
  );

  // Campos exclusivos de criação
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [copied, setCopied] = useState(false);

  // Modal de troca de senha no modo edição
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "error" | "success"; message: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const effectiveSet = useMemo(() => new Set<Permission>(effectivePermissions), [effectivePermissions]);

  function handleRoleChange(nextRole: SystemRoleCode) {
    setRoleCode(nextRole);
    setEffectivePermissions([...ROLE_DEFAULT_PERMISSIONS[nextRole]]);
  }

  function handleToggleUnit(unitId: string, checked: boolean) {
    setSelectedUnitIds((current) => {
      if (checked) {
        return current.includes(unitId) ? current : [...current, unitId];
      }
      return current.filter((id) => id !== unitId);
    });
  }

  function handleToggleMatrixItem(codes: readonly Permission[], checked: boolean) {
    if (roleCode === "ADMIN") return;
    setEffectivePermissions((current) => {
      const next = new Set<Permission>(current);
      for (const code of codes) {
        if (checked) {
          next.add(code);
        } else {
          next.delete(code);
        }
      }
      return Array.from(next);
    });
  }

  function handleRestoreDefaults() {
    setEffectivePermissions([...ROLE_DEFAULT_PERMISSIONS[roleCode]]);
  }

  function handleGeneratePassword() {
    setPassword(generateStrongPassword());
    setShowPassword(true);
    setCopied(false);
  }

  async function handleCopyPassword() {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setFeedback({ type: "error", message: "Não foi possível copiar a senha." });
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);

    const overrides = computePermissionOverrides(roleCode, effectiveSet);

    if (mode === "create") {
      const parsed = createUserSchema.safeParse({
        name,
        email,
        phone,
        roleCode,
        unitIds: selectedUnitIds,
        overrides,
        password,
        mustChangePassword,
      });

      if (!parsed.success) {
        setFeedback({ type: "error", message: parsed.error.issues[0]?.message ?? "Verifique os dados informados." });
        return;
      }

      startTransition(async () => {
        const result = await createUserAction(parsed.data);
        if (!result.ok) {
          setFeedback({ type: "error", message: result.error });
          return;
        }
        router.push("/configuracoes/usuarios?status=criado");
        router.refresh();
      });
      return;
    }

    if (!user) return;
    const parsed = updateUserSchema.safeParse({
      profileId: user.id,
      name,
      email,
      phone,
      roleCode,
      unitIds: selectedUnitIds,
      overrides,
    });

    if (!parsed.success) {
      setFeedback({ type: "error", message: parsed.error.issues[0]?.message ?? "Verifique os dados informados." });
      return;
    }

    startTransition(async () => {
      const result = await updateUserAction(parsed.data);
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        return;
      }
      setFeedback({ type: "success", message: "Alterações salvas com sucesso." });
      router.refresh();
    });
  }

  const archivedUser = Boolean(user?.deletedAt);

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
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

      <Card className="p-6">
        <div className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-foreground text-lg font-semibold">Dados do usuário</h2>
            <p className="text-muted mt-1 text-sm">Identificação, perfil de acesso e ambientes permitidos.</p>
          </div>
          {mode === "edit" && user && !archivedUser && (
            <Button type="button" variant="secondary" onClick={() => setPasswordDialogOpen(true)}>
              <KeyRound className="h-4 w-4" />
              Trocar senha
            </Button>
          )}
        </div>

        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="user-name" className="text-foreground text-sm font-medium">
              Nome completo
            </label>
            <Input
              id="user-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ex.: Ana Paula Silva"
              className="mt-1.5"
              disabled={isPending || archivedUser}
              required
            />
          </div>

          <div>
            <label htmlFor="user-email" className="text-foreground text-sm font-medium">
              E-mail (login)
            </label>
            <Input
              id="user-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="usuario@empresa.com.br"
              className="mt-1.5"
              disabled={isPending || archivedUser}
              required
            />
          </div>

          <div>
            <label htmlFor="user-phone" className="text-foreground text-sm font-medium">
              Telefone / WhatsApp
            </label>
            <Input
              id="user-phone"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="(00) 00000-0000"
              className="mt-1.5"
              disabled={isPending || archivedUser}
            />
          </div>

          <div>
            <label htmlFor="user-role" className="text-foreground text-sm font-medium">
              Perfil
            </label>
            <select
              id="user-role"
              value={roleCode}
              onChange={(event) => handleRoleChange(event.target.value as SystemRoleCode)}
              disabled={isPending || archivedUser || isSelf}
              className="mt-1.5 h-10 w-full rounded-lg border px-3 text-sm outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              {SYSTEM_ROLE_CODES.map((code) => (
                <option key={code} value={code}>
                  {ROLE_LABELS[code]}
                </option>
              ))}
            </select>
            {isSelf && (
              <p className="text-muted mt-1 text-xs">Não é possível alterar o próprio perfil de administrador.</p>
            )}
          </div>
        </div>

        <fieldset className="mt-6 border-t pt-5">
          <legend className="text-foreground text-sm font-medium">Ambientes permitidos</legend>
          <p className="text-muted mt-1 text-xs">
            Selecione os ambientes operacionais que este usuário pode acessar.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {units.map((unit) => {
              const checked = selectedUnitIds.includes(unit.id);
              const unitInputId = `unit-${unit.id}`;
              return (
                <label
                  key={unit.id}
                  htmlFor={unitInputId}
                  className="bg-surface hover:bg-accent/30 flex cursor-pointer items-center gap-3 rounded-lg border p-3"
                >
                  <input
                    id={unitInputId}
                    type="checkbox"
                    className="accent-primary h-4 w-4 rounded"
                    checked={checked}
                    disabled={isPending || archivedUser}
                    onChange={(event) => handleToggleUnit(unit.id, event.target.checked)}
                  />
                  <span>
                    <span className="text-foreground block text-sm font-medium">{unit.name}</span>
                    <span className="text-muted block text-xs">
                      {unit.type === "STORE_DELIVERY" ? "Loja e Delivery" : "Assistência Técnica"}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {mode === "create" && (
          <div className="mt-6 space-y-4 border-t pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-foreground text-sm font-semibold">Senha inicial</h3>
                <p className="text-muted text-xs">
                  Exibida uma única vez durante o cadastro. Copie antes de salvar para repassar ao usuário.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button type="button" variant="secondary" onClick={handleGeneratePassword}>
                  <RefreshCw className="h-4 w-4" />
                  Gerar senha forte
                </Button>
                {password && (
                  <Button type="button" variant="secondary" onClick={handleCopyPassword}>
                    {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    {copied ? "Copiada" : "Copiar"}
                  </Button>
                )}
              </div>
            </div>

            <div className="relative max-w-md">
              <label htmlFor="initial-password" className="sr-only">
                Senha inicial
              </label>
              <Input
                id="initial-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={10}
                placeholder="Mínimo 10 caracteres, com letra e número"
                className="pr-10"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((current) => !current)}
                aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                className="text-muted hover:text-foreground absolute top-1/2 right-2.5 -translate-y-1/2 p-1"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                className="accent-primary h-4 w-4 rounded"
                checked={mustChangePassword}
                onChange={(event) => setMustChangePassword(event.target.checked)}
              />
              <span className="text-foreground">Exigir troca de senha no primeiro acesso</span>
            </label>
          </div>
        )}
      </Card>

      <PermissionMatrix
        roleCode={roleCode}
        effectivePermissions={effectiveSet}
        onToggleItem={handleToggleMatrixItem}
        onRestoreDefaults={handleRestoreDefaults}
        disabled={isPending || archivedUser}
      />

      <div className="flex flex-wrap items-center justify-end gap-3">
        <Link
          href="/configuracoes/usuarios"
          className="bg-card hover:bg-accent/30 inline-flex h-10 items-center justify-center rounded-lg border px-4 text-sm font-semibold"
        >
          Voltar para lista
        </Link>
        {!archivedUser && (
          <Button type="submit" disabled={isPending}>
            <Save className="h-4 w-4" />
            {isPending ? "Salvando…" : mode === "create" ? "Cadastrar usuário" : "Salvar alterações"}
          </Button>
        )}
      </div>

      {mode === "edit" && user && (
        <PasswordDialog
          open={passwordDialogOpen}
          profileId={user.id}
          userName={user.name}
          onClose={() => setPasswordDialogOpen(false)}
          onSuccess={(message) => setFeedback({ type: "success", message })}
        />
      )}
    </form>
  );
}

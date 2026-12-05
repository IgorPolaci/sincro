"use client";

import { RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  ROLE_DEFAULT_PERMISSIONS,
  ROLE_LABELS,
  type Permission,
  type SystemRoleCode,
} from "@/lib/permission-catalog";
import { PERMISSION_MATRIX_GROUPS } from "./schema";

type PermissionMatrixProps = {
  roleCode: SystemRoleCode;
  effectivePermissions: ReadonlySet<Permission>;
  onToggleItem: (codes: readonly Permission[], checked: boolean) => void;
  onRestoreDefaults: () => void;
  disabled?: boolean;
};

export function PermissionMatrix({
  roleCode,
  effectivePermissions,
  onToggleItem,
  onRestoreDefaults,
  disabled = false,
}: PermissionMatrixProps) {
  const isAdmin = roleCode === "ADMIN";
  const defaultSet = new Set<Permission>(ROLE_DEFAULT_PERMISSIONS[roleCode]);

  let divergenceCount = 0;
  if (!isAdmin) {
    for (const group of PERMISSION_MATRIX_GROUPS) {
      for (const item of group.items) {
        if (item.adminOnly) continue;
        const checked = effectivePermissions.has(item.primaryCode);
        const baseline = defaultSet.has(item.primaryCode);
        if (checked !== baseline) divergenceCount += 1;
      }
    }
  }

  return (
    <Card className="p-6">
      <div className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-foreground text-lg font-semibold">Permissões por funcionalidade</h2>
          <p className="text-muted mt-1 text-sm">
            {isAdmin
              ? "O perfil Administrador possui acesso total e irrevogável a todas as funcionalidades."
              : `Base do perfil ${ROLE_LABELS[roleCode]}. Alterações individuais sobrescrevem o padrão do perfil.`}
          </p>
        </div>
        {!isAdmin && (
          <Button
            type="button"
            variant="secondary"
            onClick={onRestoreDefaults}
            disabled={disabled || divergenceCount === 0}
          >
            <RotateCcw className="h-4 w-4" />
            Restaurar padrão do perfil
          </Button>
        )}
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {PERMISSION_MATRIX_GROUPS.map((group) => (
          <section key={group.id} className="bg-surface rounded-xl border p-4">
            <h3 className="text-foreground text-sm font-semibold">{group.label}</h3>
            <div className="mt-3 space-y-2.5">
              {group.items.map((item) => {
                const lockedAdmin = isAdmin || Boolean(item.adminOnly);
                const checked = isAdmin
                  ? true
                  : item.adminOnly
                    ? false
                    : effectivePermissions.has(item.primaryCode);
                const baseline = isAdmin ? true : defaultSet.has(item.primaryCode);
                const diverges = !isAdmin && !item.adminOnly && checked !== baseline;
                const inputId = `perm-${item.id}`;

                return (
                  <label
                    key={item.id}
                    htmlFor={inputId}
                    className={`flex items-start gap-3 rounded-lg border p-3 transition ${
                      diverges ? "border-primary/60 bg-primary/5" : "bg-card/60"
                    } ${lockedAdmin || disabled ? "cursor-not-allowed opacity-75" : "hover:bg-accent/30 cursor-pointer"}`}
                  >
                    <input
                      id={inputId}
                      type="checkbox"
                      className="accent-primary mt-0.5 h-4 w-4 shrink-0 rounded"
                      checked={checked}
                      disabled={disabled || lockedAdmin}
                      onChange={(event) => onToggleItem(item.codes, event.target.checked)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-foreground text-sm font-medium">{item.label}</span>
                        {diverges && (
                          <Badge tone={checked ? "success" : "warning"}>
                            {checked ? "Adicionado" : "Removido"}
                          </Badge>
                        )}
                        {item.adminOnly && !isAdmin && <Badge tone="neutral">Somente Admin</Badge>}
                      </span>
                      <span className="text-muted mt-0.5 block text-xs">{item.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </Card>
  );
}

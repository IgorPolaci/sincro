"use client";

import { RotateCcw, ShieldCheck } from "lucide-react";
import {
  getDefaultPermissionsForStoreRole,
  type BusinessUnitType,
  type Permission,
} from "@/lib/permission-catalog";
import { STORE_MODULE_CATALOG } from "./schema";

export function PermissionMatrix({
  unitId,
  unitType,
  roleCode,
  effectivePermissions,
  isOrgAdmin = false,
  disabled = false,
  onTogglePermission,
  onToggleModule,
  onResetDefaults,
}: {
  unitId: string;
  unitType: BusinessUnitType;
  roleCode: string;
  effectivePermissions: ReadonlySet<Permission>;
  isOrgAdmin?: boolean;
  disabled?: boolean;
  onTogglePermission: (code: Permission) => void;
  onToggleModule: (codes: readonly Permission[], granted: boolean) => void;
  onResetDefaults: () => void;
}) {
  const modules = STORE_MODULE_CATALOG[unitType];
  const defaultPermissions = new Set<Permission>(getDefaultPermissionsForStoreRole(roleCode, unitType));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-white">Módulos e permissões desta loja</h4>
          <p className="text-muted text-xs">
            As ações marcadas em azul seguem o perfil escolhido; ajustes individuais sobrescrevem o padrão apenas
            nesta loja.
          </p>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={onResetDefaults}
          className="border-border bg-surface-elevated hover:border-primary/40 hover:text-primary inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium text-slate-200 transition disabled:opacity-50"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Restaurar padrão do perfil
        </button>
      </div>

      {isOrgAdmin && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <span>
            Administrador da organização: enquanto este colaborador tiver acesso global de administrador, ele opera
            todos os módulos aplicáveis nas lojas liberadas. Os ajustes abaixo ficam salvos para o perfil local caso o
            acesso global seja removido.
          </span>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {modules.map((moduleDef) => {
          const allGranted = moduleDef.items.every((item) => effectivePermissions.has(item.code));
          const grantedCount = moduleDef.items.filter((item) => effectivePermissions.has(item.code)).length;
          const moduleCodes = moduleDef.items.map((item) => item.code);

          return (
            <div
              key={`${unitId}-${moduleDef.key}`}
              className="rounded-xl border border-white/10 bg-[#0b101b]/70 p-3.5"
            >
              <div className="mb-3 flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h5 className="text-xs font-bold tracking-wide text-white uppercase">{moduleDef.title}</h5>
                    <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                      {grantedCount}/{moduleDef.items.length}
                    </span>
                  </div>
                  <p className="text-muted mt-0.5 text-[11px]">{moduleDef.description}</p>
                </div>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onToggleModule(moduleCodes, !allGranted)}
                  className="shrink-0 rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:border-white/30 hover:bg-white/10 disabled:opacity-50"
                >
                  {allGranted ? "Bloquear módulo" : "Liberar módulo"}
                </button>
              </div>

              <div className="space-y-1.5">
                {moduleDef.items.map((item) => {
                  const checked = effectivePermissions.has(item.code);
                  const isDefault = defaultPermissions.has(item.code);
                  const isOverride = checked !== isDefault;

                  return (
                    <label
                      key={`${unitId}-${item.code}`}
                      className={`flex cursor-pointer items-start justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
                        checked
                          ? "border-primary/35 bg-primary/8 text-slate-100"
                          : "border-white/8 bg-white/[0.02] text-slate-400"
                      }`}
                    >
                      <span className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          onChange={() => onTogglePermission(item.code)}
                          className="accent-primary mt-0.5 h-3.5 w-3.5 rounded"
                        />
                        <span>
                          <span className="block font-medium text-slate-100">{item.label}</span>
                          <span className="block text-[11px] text-slate-400">{item.description}</span>
                        </span>
                      </span>

                      <span className="flex shrink-0 flex-col items-end gap-1">
                        {isOverride ? (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              checked
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-red-500/20 text-red-300"
                            }`}
                          >
                            {checked ? "Liberado individualmente" : "Bloqueado individualmente"}
                          </span>
                        ) : (
                          <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-slate-400">
                            {isDefault ? "Herdado do perfil" : "Fora do perfil"}
                          </span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

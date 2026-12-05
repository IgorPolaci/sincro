"use client";

import { useEffect, useState, useTransition } from "react";
import { Check, Copy, Eye, EyeOff, KeyRound, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { changeUserPasswordAction } from "./actions";
import { changePasswordSchema, generateStrongPassword } from "./schema";

type PasswordDialogProps = {
  open: boolean;
  profileId: string;
  userName: string;
  onClose: () => void;
  onSuccess?: (message: string) => void;
};

export function PasswordDialog({ open, profileId, userName, onClose, onSuccess }: PasswordDialogProps) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  function handleClose() {
    setPassword("");
    setConfirmation("");
    setMustChangePassword(true);
    setShowPassword(false);
    setCopied(false);
    setError(null);
    onClose();
  }

  function handleGenerate() {
    const generated = generateStrongPassword();
    setPassword(generated);
    setConfirmation(generated);
    setShowPassword(true);
    setCopied(false);
    setError(null);
  }

  async function handleCopy() {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Não foi possível copiar a senha para a área de transferência.");
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsed = changePasswordSchema.safeParse({
      profileId,
      password,
      confirmation,
      mustChangePassword,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Confira os campos da senha.");
      return;
    }

    startTransition(async () => {
      const result = await changeUserPasswordAction(parsed.data);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setPassword("");
      setConfirmation("");
      onSuccess?.(`Senha de ${userName} atualizada com sucesso.`);
      handleClose();
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="presentation"
      onClick={handleClose}
    >
      <Card
        role="dialog"
        aria-modal="true"
        aria-labelledby="password-dialog-title"
        className="w-full max-w-md p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b pb-4">
          <div className="flex items-center gap-3">
            <span className="bg-primary/10 text-primary inline-flex h-10 w-10 items-center justify-center rounded-xl">
              <KeyRound className="h-5 w-5" />
            </span>
            <div>
              <h2 id="password-dialog-title" className="text-foreground text-lg font-semibold">
                Trocar senha
              </h2>
              <p className="text-muted text-xs">{userName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fechar janela de troca de senha"
            className="text-muted hover:text-foreground rounded-lg p-1.5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="dialog-password" className="text-foreground text-sm font-medium">
                Nova senha
              </label>
              <div className="flex items-center gap-2">
                <Button type="button" variant="ghost" className="h-8 px-2 text-xs" onClick={handleGenerate}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  Gerar senha forte
                </Button>
                {password && (
                  <Button type="button" variant="ghost" className="h-8 px-2 text-xs" onClick={handleCopy}>
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? "Copiada" : "Copiar"}
                  </Button>
                )}
              </div>
            </div>
            <div className="relative mt-1.5">
              <Input
                id="dialog-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={10}
                placeholder="Mínimo 10 caracteres, letra e número"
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
          </div>

          <div>
            <label htmlFor="dialog-password-confirm" className="text-foreground text-sm font-medium">
              Confirmar nova senha
            </label>
            <Input
              id="dialog-password-confirm"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              minLength={10}
              placeholder="Repita a nova senha"
              className="mt-1.5"
              required
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              className="accent-primary h-4 w-4 rounded"
              checked={mustChangePassword}
              onChange={(event) => setMustChangePassword(event.target.checked)}
            />
            <span className="text-foreground">Exigir troca de senha no próximo acesso</span>
          </label>

          <p className="text-muted text-xs">
            A senha não é armazenada em texto legível nem exibida novamente após salvar.
          </p>

          {error && (
            <p role="alert" className="text-sm text-red-500">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 border-t pt-4">
            <Button type="button" variant="secondary" onClick={handleClose} disabled={isPending}>
              Cancelar
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? "Salvando…" : "Atualizar senha"}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

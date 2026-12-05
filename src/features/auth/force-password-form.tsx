"use client";

import { useActionState } from "react";
import { completeFirstAccessPassword, type PasswordState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const initial: PasswordState = {};

export function ForcePasswordForm() {
  const [state, action, pending] = useActionState(completeFirstAccessPassword, initial);

  return (
    <form action={action} className="mt-6 space-y-4">
      <label className="block text-sm font-medium text-foreground">
        Nova senha
        <Input
          className="mt-2"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          placeholder="Mínimo 10 caracteres, com letra e número"
          required
        />
      </label>
      <label className="block text-sm font-medium text-foreground">
        Confirme a nova senha
        <Input
          className="mt-2"
          name="confirmation"
          type="password"
          autoComplete="new-password"
          minLength={10}
          placeholder="Repita a nova senha"
          required
        />
      </label>
      {state.error && (
        <p role="alert" className="text-sm text-red-700">
          {state.error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Salvando senha…" : "Definir senha e continuar"}
      </Button>
    </form>
  );
}

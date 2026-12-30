"use client";

import { cn } from "@/lib/utils";
import type { WaitState } from "@/hooks/use-response-waits";

/**
 * Etiqueta de tempo de resposta (spec LMKANBAN §6):
 *   no prazo   → "⏱ 5 de 15 min" (+ " · pausado" fora do expediente)
 *   atrasado   → vermelho "⏱ Atrasado N min"
 *   atendido com atraso (só gerente) → âmbar contornado
 */
export function ResponseBadge({
  state,
  isManager,
  className,
}: {
  state: WaitState | null;
  isManager: boolean;
  className?: string;
}) {
  if (!state) return null;
  const base = "inline-flex items-center whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-semibold";
  if (state.open) {
    if (state.late) {
      return (
        <span className={cn(base, "bg-destructive text-white", className)}>
          ⏱ Atrasado {state.lateMin} min
          {isManager && <> · {state.sellerName ?? "Sem vendedor"}</>}
        </span>
      );
    }
    return (
      <span className={cn(base, "bg-muted text-muted-foreground", className)}>
        ⏱ {state.elapsedMin} de {state.goalMin} min{state.paused ? " · pausado" : ""}
      </span>
    );
  }
  if (state.late && isManager) {
    return (
      <span className={cn(base, "border border-amber-500/70 text-amber-600 dark:text-amber-400", className)}>
        Atendido com {state.lateMin} min de atraso{state.sellerName ? ` · ${state.sellerName}` : ""}
      </span>
    );
  }
  return null;
}

/** Glow + red border while a wait is open and late. */
export function isLateOpen(state: WaitState | null): boolean {
  return !!state && state.open && state.late;
}

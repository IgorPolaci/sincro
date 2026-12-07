"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Loader2, Search, UserPlus, X } from "lucide-react";
import { searchServiceOrderCustomers } from "./actions";
import {
  filterCustomersLocally,
  formatCustomerMeta,
  type CustomerOption,
} from "./customer-search";

type CustomerComboboxProps = {
  name: string;
  initialCustomers: CustomerOption[];
  required?: boolean;
};

export function CustomerCombobox({
  name,
  initialCustomers,
  required = false,
}: CustomerComboboxProps) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestSeqRef = useRef(0);

  const [selected, setSelected] = useState<CustomerOption | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [remoteResults, setRemoteResults] = useState<CustomerOption[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const options = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      return initialCustomers;
    }

    const localMatches = filterCustomersLocally(initialCustomers, trimmed);
    if (!remoteResults) {
      return localMatches;
    }

    const merged = new Map<string, CustomerOption>();
    for (const customer of remoteResults) {
      merged.set(customer.id, customer);
    }
    for (const customer of localMatches) {
      if (!merged.has(customer.id)) {
        merged.set(customer.id, customer);
      }
    }
    return Array.from(merged.values());
  }, [initialCustomers, query, remoteResults]);

  function scheduleRemoteSearch(nextQuery: string) {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    const trimmed = nextQuery.trim();
    if (!trimmed) {
      requestSeqRef.current += 1;
      setRemoteResults(null);
      setSearching(false);
      return;
    }

    const seq = ++requestSeqRef.current;
    setSearching(true);

    timerRef.current = setTimeout(async () => {
      try {
        const rows = await searchServiceOrderCustomers(trimmed);
        if (requestSeqRef.current !== seq) return;
        setRemoteResults(rows);
      } catch {
        if (requestSeqRef.current !== seq) return;
        setRemoteResults([]);
      } finally {
        if (requestSeqRef.current === seq) {
          setSearching(false);
        }
      }
    }, 200);
  }

  function handleQueryChange(nextQuery: string) {
    setQuery(nextQuery);
    setOpen(true);
    setActiveIndex(0);
    scheduleRemoteSearch(nextQuery);
  }

  function handleSelect(customer: CustomerOption) {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    requestSeqRef.current += 1;
    setSelected(customer);
    setQuery("");
    setRemoteResults(null);
    setSearching(false);
    setOpen(false);
  }

  function handleClearSelected() {
    setSelected(null);
    setQuery("");
    setRemoteResults(null);
    setSearching(false);
    setOpen(true);
    setActiveIndex(0);
    setTimeout(() => {
      inputRef.current?.focus();
    }, 0);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      setOpen(true);
      return;
    }

    if (event.key === "Escape") {
      setOpen(false);
      return;
    }

    if (!open || options.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % options.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
    } else if (event.key === "Enter") {
      const target = options[activeIndex] ?? options[0];
      if (target) {
        event.preventDefault();
        handleSelect(target);
      }
    }
  }

  const safeActiveIndex = options.length > 0 ? Math.min(activeIndex, options.length - 1) : -1;

  return (
    <div ref={containerRef} className="relative mt-2">
      <input type="hidden" name={name} value={selected?.id ?? ""} />

      {selected ? (
        <div className="flex min-h-10 items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-1.5">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">{selected.name}</p>
            <p className="truncate text-xs text-muted">{formatCustomerMeta(selected)}</p>
          </div>
          <button
            type="button"
            onClick={handleClearSelected}
            aria-label="Trocar cliente"
            className="shrink-0 rounded-md p-1 text-muted transition hover:bg-surface hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={
              open && safeActiveIndex >= 0 ? `${listboxId}-option-${safeActiveIndex}` : undefined
            }
            required={required}
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(event) => handleQueryChange(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Buscar por nome, CPF/CNPJ ou telefone..."
            autoComplete="off"
            className="h-10 w-full rounded-lg border border-border bg-card pr-9 pl-9 text-sm text-foreground outline-none transition placeholder:text-muted focus:border-primary"
          />
          {searching ? (
            <Loader2 className="absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 animate-spin text-muted" />
          ) : query ? (
            <button
              type="button"
              onClick={() => handleQueryChange("")}
              aria-label="Limpar busca"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      )}

      {open && !selected ? (
        <div
          id={listboxId}
          role="listbox"
          className="absolute z-30 mt-1.5 max-h-72 w-full overflow-y-auto rounded-lg border border-border bg-surface-elevated p-1 shadow-lg"
        >
          {options.length > 0 ? (
            <>
              {options.map((customer, index) => {
                const isActive = index === safeActiveIndex;
                return (
                  <button
                    key={customer.id}
                    id={`${listboxId}-option-${index}`}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => handleSelect(customer)}
                    className={`flex w-full flex-col rounded-md px-3 py-2 text-left transition ${
                      isActive ? "bg-surface text-foreground" : "text-foreground hover:bg-surface"
                    }`}
                  >
                    <span className="truncate text-sm font-medium">{customer.name}</span>
                    <span className="truncate text-xs text-muted">
                      {formatCustomerMeta(customer)}
                    </span>
                  </button>
                );
              })}
              {!query.trim() && initialCustomers.length >= 30 ? (
                <p className="border-t border-border px-3 py-1.5 text-[11px] text-muted">
                  Digite nome, CPF/CNPJ ou telefone para buscar em todos os clientes.
                </p>
              ) : null}
            </>
          ) : (
            <div className="space-y-2 px-3 py-3 text-xs text-muted">
              <p>
                {searching
                  ? "Buscando clientes..."
                  : `Nenhum cliente encontrado para "${query.trim()}".`}
              </p>
              {!searching ? (
                <Link
                  href="/clientes/novo"
                  className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Cadastrar novo cliente
                </Link>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

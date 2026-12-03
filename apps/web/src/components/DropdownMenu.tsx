"use client";

import { useEffect, useRef, useState } from "react";

export type MenuItem = {
  label: string;
  hint?: string;
  onClick?: () => void;
  href?: string;
  danger?: boolean;
  disabled?: boolean;
};

export default function DropdownMenu({
  trigger,
  items,
  triggerClassName,
  title,
}: {
  trigger: React.ReactNode;
  items: MenuItem[];
  triggerClassName?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const itemCls = (it: MenuItem) =>
    [
      "flex w-full flex-col items-start rounded-md px-3 py-2 text-left text-sm transition",
      it.danger
        ? "text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
        : "text-gray-800 dark:text-slate-200 hover:bg-gray-50 dark:hover:bg-slate-800",
      it.disabled ? "pointer-events-none opacity-50" : "",
    ].join(" ");

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        title={title}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={
          triggerClassName ??
          "inline-flex h-9 items-center gap-1.5 rounded-md border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-sm font-medium text-gray-800 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700"
        }
      >
        {trigger}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-30 mt-1.5 min-w-[220px] rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5 shadow-lg"
        >
          {items.map((it, i) =>
            it.href ? (
              <a
                key={i}
                role="menuitem"
                href={it.href}
                className={itemCls(it)}
                onClick={() => setOpen(false)}
              >
                <span className="font-medium">{it.label}</span>
                {it.hint && <span className="text-xs text-gray-500 dark:text-slate-400">{it.hint}</span>}
              </a>
            ) : (
              <button
                key={i}
                type="button"
                role="menuitem"
                disabled={it.disabled}
                className={itemCls(it)}
                onClick={() => {
                  setOpen(false);
                  it.onClick?.();
                }}
              >
                <span className="font-medium">{it.label}</span>
                {it.hint && <span className="text-xs text-gray-500 dark:text-slate-400">{it.hint}</span>}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}

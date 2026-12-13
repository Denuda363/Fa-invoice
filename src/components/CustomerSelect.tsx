import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, UserPlus, X } from "lucide-react";
import { Customer } from "../types";

interface CustomerSelectProps {
  customers: Customer[];
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

export function CustomerSelect({
  customers,
  value,
  onChange,
  required,
  placeholder = "Ketik atau pilih konsumen...",
  autoFocus,
  inputRef: externalRef,
}: CustomerSelectProps) {
  const internalRef = useRef<HTMLInputElement | null>(null);
  const inputElRef = externalRef || internalRef;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [showAllOnOpen, setShowAllOnOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 280,
  });

  const sortedCustomers = useMemo(() => {
    return [...customers].sort((a, b) =>
      a.name.localeCompare(b.name, "id", { sensitivity: "base" })
    );
  }, [customers]);

  const filteredCustomers = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (showAllOnOpen || !q) return sortedCustomers;
    return sortedCustomers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.phone && c.phone.toLowerCase().includes(q)) ||
        (c.address && c.address.toLowerCase().includes(q))
    );
  }, [sortedCustomers, value, showAllOnOpen]);

  const exactMatch = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return false;
    return sortedCustomers.some((c) => c.name.trim().toLowerCase() === q);
  }, [sortedCustomers, value]);

  const updatePosition = () => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const maxDropdownH = 260;
    const openUpward = spaceBelow < maxDropdownH && rect.top > spaceBelow;
    setCoords({
      top: openUpward ? Math.max(8, rect.top - Math.min(maxDropdownH, 240) - 6) : rect.bottom + 6,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - Math.max(rect.width, 260) - 8)),
      width: Math.max(rect.width, 240),
    });
  };

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        dropdownRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };

    const handleReposition = () => updatePosition();

    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("scroll", handleReposition, true);
    window.addEventListener("resize", handleReposition);

    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("resize", handleReposition);
    };
  }, [isOpen]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [filteredCustomers.length, value]);

  const selectCustomer = (name: string) => {
    onChange(name);
    setIsOpen(false);
    setShowAllOnOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      setIsOpen(true);
      setShowAllOnOpen(true);
      return;
    }

    if (!isOpen) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filteredCustomers.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % filteredCustomers.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filteredCustomers.length > 0) {
        setHighlightedIndex(
          (prev) => (prev - 1 + filteredCustomers.length) % filteredCustomers.length
        );
      }
    } else if (e.key === "Enter") {
      if (filteredCustomers.length > 0 && highlightedIndex < filteredCustomers.length) {
        e.preventDefault();
        selectCustomer(filteredCustomers[highlightedIndex].name);
      } else {
        setIsOpen(false);
      }
    } else if (e.key === "Escape") {
      setIsOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search
          size={15}
          className="pointer-events-none absolute left-3 text-slate-400"
        />
        <input
          ref={inputElRef}
          type="text"
          required={required}
          autoFocus={autoFocus}
          value={value}
          onFocus={() => {
            setShowAllOnOpen(true);
            setIsOpen(true);
          }}
          onChange={(e) => {
            setShowAllOnOpen(false);
            onChange(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-14 py-2 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none transition-colors"
        />
        <div className="absolute right-1.5 flex items-center gap-0.5">
          {value && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange("");
                setShowAllOnOpen(true);
                setIsOpen(true);
                inputElRef.current?.focus();
              }}
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              title="Hapus pilihan konsumen"
              aria-label="Hapus pilihan konsumen"
            >
              <X size={14} />
            </button>
          )}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setShowAllOnOpen(true);
              setIsOpen((prev) => !prev);
              inputElRef.current?.focus();
            }}
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            title="Pilih dari daftar konsumen"
            aria-label="Tampilkan daftar konsumen"
          >
            <ChevronDown
              size={15}
              className={`transition-transform duration-150 ${isOpen ? "rotate-180" : ""}`}
            />
          </button>
        </div>
      </div>

      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: coords.width,
              zIndex: 80,
            }}
            className="rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden"
          >
            <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between text-[11px] text-slate-500">
              <span>
                {filteredCustomers.length > 0
                  ? `${filteredCustomers.length} konsumen ditemukan`
                  : "Tidak ada di daftar tersimpan"}
              </span>
              {value.trim() && !exactMatch && (
                <span className="inline-flex items-center gap-1 font-semibold text-blue-600">
                  <UserPlus size={12} />
                  Konsumen baru
                </span>
              )}
            </div>

            <div className="max-h-56 overflow-y-auto py-1">
              {filteredCustomers.length > 0 ? (
                filteredCustomers.map((c, idx) => {
                  const isSelected =
                    c.name.trim().toLowerCase() === value.trim().toLowerCase();
                  const isHighlighted = idx === highlightedIndex;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => selectCustomer(c.name)}
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors ${
                        isSelected
                          ? "bg-blue-50 text-blue-900 font-semibold"
                          : isHighlighted
                          ? "bg-slate-100 text-slate-900"
                          : "text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm truncate">{c.name}</div>
                        {(c.phone || c.address) && (
                          <div className="text-[11px] text-slate-500 truncate">
                            {[c.phone, c.address].filter(Boolean).join(" · ")}
                          </div>
                        )}
                      </div>
                      {isSelected && (
                        <Check size={15} className="text-blue-600 shrink-0" />
                      )}
                    </button>
                  );
                })
              ) : (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setIsOpen(false)}
                  className="w-full px-3 py-2.5 text-left text-xs text-slate-600 hover:bg-slate-50 flex items-center gap-2"
                >
                  <UserPlus size={14} className="text-blue-600 shrink-0" />
                  <span>
                    Gunakan nama <strong className="text-slate-900">"{value.trim()}"</strong> sebagai konsumen baru
                  </span>
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

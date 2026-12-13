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
  const dropdownSearchRef = useRef<HTMLInputElement | null>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [showAllOnOpen, setShowAllOnOpen] = useState(false);
  const [dropdownSearch, setDropdownSearch] = useState("");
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

  // Active search query: prioritize the dedicated dropdown search input if non-empty,
  // otherwise use the main input text unless opened via focus/chevron to browse all.
  const activeQuery = useMemo(() => {
    const innerQ = dropdownSearch.trim();
    if (innerQ) return innerQ;
    if (showAllOnOpen) return "";
    return value.trim();
  }, [dropdownSearch, showAllOnOpen, value]);

  const filteredCustomers = useMemo(() => {
    const q = activeQuery.toLowerCase();
    if (!q) return sortedCustomers;
    return sortedCustomers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.phone && c.phone.toLowerCase().includes(q)) ||
        (c.address && c.address.toLowerCase().includes(q))
    );
  }, [sortedCustomers, activeQuery]);

  const exactMatch = useMemo(() => {
    const q = activeQuery.trim().toLowerCase();
    if (!q) return false;
    return sortedCustomers.some((c) => c.name.trim().toLowerCase() === q);
  }, [sortedCustomers, activeQuery]);

  const updatePosition = () => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const maxDropdownH = 320;
    const openUpward = spaceBelow < maxDropdownH && rect.top > spaceBelow;
    setCoords({
      top: openUpward
        ? Math.max(8, rect.top - Math.min(maxDropdownH, 300) - 6)
        : rect.bottom + 6,
      left: Math.max(
        8,
        Math.min(rect.left, window.innerWidth - Math.max(rect.width, 280) - 8)
      ),
      width: Math.max(rect.width, 280),
    });
  };

  useEffect(() => {
    if (!isOpen) {
      setDropdownSearch("");
      return;
    }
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
  }, [filteredCustomers.length, activeQuery]);

  const selectCustomer = (name: string) => {
    onChange(name);
    setDropdownSearch("");
    setIsOpen(false);
    setShowAllOnOpen(false);
  };

  const handleNavigationKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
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
          (prev) =>
            (prev - 1 + filteredCustomers.length) % filteredCustomers.length
        );
      }
    } else if (e.key === "Enter") {
      if (
        filteredCustomers.length > 0 &&
        highlightedIndex < filteredCustomers.length
      ) {
        e.preventDefault();
        selectCustomer(filteredCustomers[highlightedIndex].name);
      } else if (dropdownSearch.trim()) {
        e.preventDefault();
        selectCustomer(dropdownSearch.trim());
      } else {
        setIsOpen(false);
      }
    } else if (e.key === "Escape") {
      setIsOpen(false);
      inputElRef.current?.focus();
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
            setDropdownSearch("");
            onChange(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onKeyDown={handleNavigationKeyDown}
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
                setDropdownSearch("");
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
              setIsOpen((prev) => {
                const next = !prev;
                if (next) {
                  window.requestAnimationFrame(() => {
                    dropdownSearchRef.current?.focus();
                  });
                }
                return next;
              });
            }}
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            title="Cari & pilih dari daftar konsumen"
            aria-label="Cari dan tampilkan daftar konsumen"
          >
            <ChevronDown
              size={15}
              className={`transition-transform duration-150 ${
                isOpen ? "rotate-180" : ""
              }`}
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
            {/* Dedicated Search Bar Inside Customer Picker */}
            <div className="p-2 border-b border-slate-100 bg-slate-50/80 space-y-1.5">
              <div className="relative flex items-center">
                <Search
                  size={13}
                  className="pointer-events-none absolute left-2.5 text-slate-400"
                />
                <input
                  ref={dropdownSearchRef}
                  type="text"
                  value={dropdownSearch}
                  onChange={(e) => setDropdownSearch(e.target.value)}
                  onKeyDown={handleNavigationKeyDown}
                  placeholder="Cari nama, no. HP, atau alamat..."
                  className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-7 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none"
                />
                {dropdownSearch && (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setDropdownSearch("");
                      dropdownSearchRef.current?.focus();
                    }}
                    className="absolute right-1.5 p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                    aria-label="Bersihkan pencarian konsumen"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              <div className="px-1 flex items-center justify-between text-[11px] text-slate-500">
                <span>
                  {filteredCustomers.length > 0
                    ? `${filteredCustomers.length} konsumen ditemukan`
                    : "Tidak ada di daftar tersimpan"}
                </span>
                {activeQuery && !exactMatch && (
                  <span className="inline-flex items-center gap-1 font-semibold text-blue-600">
                    <UserPlus size={12} />
                    Konsumen baru
                  </span>
                )}
              </div>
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
              ) : activeQuery ? (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => selectCustomer(activeQuery)}
                  className="w-full px-3 py-2.5 text-left text-xs text-slate-600 hover:bg-slate-50 flex items-center gap-2"
                >
                  <UserPlus size={14} className="text-blue-600 shrink-0" />
                  <span>
                    Gunakan nama{" "}
                    <strong className="text-slate-900">"{activeQuery}"</strong>{" "}
                    sebagai konsumen baru
                  </span>
                </button>
              ) : (
                <div className="px-3 py-4 text-center text-xs text-slate-500">
                  Belum ada data konsumen tersimpan. Ketik nama untuk membuat baru.
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

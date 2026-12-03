import React, { useState } from "react";
import { X, Trash2, Edit2, Save, AlertCircle } from "lucide-react";
import { Invoice, Payment } from "../types";
import { formatCurrency, safeFormatDate } from "../utils";
import { id as idLocale } from "date-fns/locale";

interface PaymentHistoryModalProps {
  invoice: Invoice | null;
  onClose: () => void;
  onEditPayment: (invoiceId: string, paymentId: string, amount: number, date: string) => void;
  onDeletePayment: (invoiceId: string, paymentId: string) => void;
}

export function PaymentHistoryModal({ invoice, onClose, onEditPayment, onDeletePayment }: PaymentHistoryModalProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState<string>("");
  const [editDate, setEditDate] = useState<string>("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!invoice) return null;

  const handleEditClick = (payment: Payment) => {
    setErrorMsg(null);
    setConfirmDeleteId(null);
    setEditingId(payment.id);
    setEditAmount(payment.amount.toString());
    setEditDate(payment.date);
  };

  const handleSaveEdit = (paymentId: string) => {
    setErrorMsg(null);
    if (!editDate.trim()) {
      setErrorMsg("Tanggal pembayaran wajib diisi.");
      return;
    }
    const numAmount = parseFloat(editAmount);
    if (isNaN(numAmount) || numAmount <= 0) {
      setErrorMsg("Masukkan jumlah pembayaran yang valid (lebih dari 0).");
      return;
    }
    const otherPayments = invoice.payments
      .filter((p) => p.id !== paymentId)
      .reduce((sum, p) => sum + p.amount, 0);
    const maxAllowed = Math.max(0, invoice.totalAmount - otherPayments);
    if (numAmount > maxAllowed) {
      setErrorMsg(
        `Nominal melebihi batas maksimal tagihan tersisa (${formatCurrency(maxAllowed)}).`
      );
      return;
    }
    onEditPayment(invoice.id, paymentId, numAmount, editDate);
    setEditingId(null);
  };

  const totalPaid = invoice.payments.reduce((sum, p) => sum + p.amount, 0);
  const remaining = Math.max(0, invoice.totalAmount - totalPaid);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-2xl rounded-xl bg-white p-4 sm:p-6 shadow-xl flex flex-col max-h-[90vh]">
        <div className="mb-4 flex items-center justify-between shrink-0">
          <h2 className="text-xl font-bold text-gray-800">
            Riwayat Pembayaran
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-gray-500 hover:bg-gray-100"
          >
            <X size={20} />
          </button>
        </div>

        <div className="mb-4 space-y-2 text-sm text-gray-600 shrink-0 bg-gray-50 p-4 rounded-lg border border-gray-100">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <p><span className="font-medium text-gray-700">Faktur:</span> {invoice.invoiceNumber}</p>
              <p><span className="font-medium text-gray-700">Konsumen:</span> {invoice.customerName}</p>
            </div>
            <div>
              <p><span className="font-medium text-gray-700">Total Tagihan:</span> {formatCurrency(invoice.totalAmount)}</p>
              <p><span className="font-medium text-gray-700">Sisa Tagihan:</span> <span className="font-semibold text-red-600">{formatCurrency(remaining)}</span></p>
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="mb-3 flex items-start justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 shrink-0">
            <div className="flex items-start gap-2">
              <AlertCircle size={15} className="mt-0.5 shrink-0 text-red-600" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-red-500 hover:text-red-700"
            >
              <X size={14} />
            </button>
          </div>
        )}

        <div className="overflow-y-auto flex-1 border rounded-lg border-gray-200">
          <table className="w-full min-w-[400px] text-left text-sm">
            <thead className="bg-gray-50 text-gray-600 border-b border-gray-200 sticky top-0">
              <tr>
                <th className="px-4 py-3 font-medium">Tanggal</th>
                <th className="px-4 py-3 font-medium">Nominal</th>
                <th className="px-4 py-3 font-medium text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {invoice.payments.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-8 text-center text-gray-500">
                    Belum ada riwayat pembayaran.
                  </td>
                </tr>
              ) : (
                invoice.payments.map((p) => {
                  const isEditing = editingId === p.id;
                  const isConfirmingDelete = confirmDeleteId === p.id;
                  return (
                    <tr key={p.id} className="hover:bg-gray-50">
                      {isEditing ? (
                        <>
                          <td className="px-4 py-2 align-middle">
                            <input
                              type="date"
                              value={editDate}
                              onChange={(e) => {
                                setErrorMsg(null);
                                setEditDate(e.target.value);
                              }}
                              className="w-full rounded border border-gray-300 px-2 py-1 text-sm outline-none focus:border-blue-500"
                            />
                          </td>
                          <td className="px-4 py-2 align-middle">
                            <input
                              type="number"
                              min="1"
                              value={editAmount}
                              onChange={(e) => {
                                setErrorMsg(null);
                                setEditAmount(e.target.value);
                              }}
                              className="w-full rounded border border-gray-300 px-2 py-1 text-sm outline-none focus:border-blue-500"
                            />
                          </td>
                          <td className="px-4 py-2 align-middle text-right space-x-2">
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(p.id)}
                              className="rounded p-1 text-green-600 hover:bg-green-50"
                              title="Simpan"
                            >
                              <Save size={18} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setErrorMsg(null);
                                setEditingId(null);
                              }}
                              className="rounded p-1 text-gray-500 hover:bg-gray-100"
                              title="Batal"
                            >
                              <X size={18} />
                            </button>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="px-4 py-3">{safeFormatDate(p.date, "dd MMM yyyy", { locale: idLocale })}</td>
                          <td className="px-4 py-3 font-medium text-gray-900">{formatCurrency(p.amount)}</td>
                          <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                            {isConfirmingDelete ? (
                              <span className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeletePayment(invoice.id, p.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="rounded bg-red-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-red-700"
                                >
                                  Yakin Hapus?
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded bg-gray-100 px-2 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-200"
                                >
                                  Batal
                                </button>
                              </span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleEditClick(p)}
                                  className="rounded p-1.5 text-blue-600 hover:bg-blue-50"
                                  title="Edit"
                                >
                                  <Edit2 size={16} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setErrorMsg(null);
                                    setConfirmDeleteId(p.id);
                                  }}
                                  className="rounded p-1.5 text-red-600 hover:bg-red-50"
                                  title="Hapus"
                                >
                                  <Trash2 size={16} />
                                </button>
                              </>
                            )}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}


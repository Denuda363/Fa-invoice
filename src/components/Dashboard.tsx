import React from "react";
import { Invoice } from "../types";
import { diffCalendarDays, formatCurrency, parseLocalDate, safeFormatDate } from "../utils";
import { TrendingUp, AlertCircle, CheckCircle2, DollarSign, Lock } from "lucide-react";
import { format, isSameMonth } from "date-fns";
import { id } from "date-fns/locale";
import { motion } from "motion/react";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { useFeatureAccess } from "../hooks/useFeatureAccess";

interface DashboardProps {
  invoices: Invoice[];
}

export function Dashboard({ invoices }: DashboardProps) {
  const { isBlocked, getBlockReason, requestFeatureAccess } = useFeatureAccess();
  const kpiLocked = isBlocked("DASHBOARD_KPI");
  const chartLocked = isBlocked("DASHBOARD_CHART");

  // Calculate Metrics
  const today = new Date();
  
  let totalPiutang = 0;
  let piutangJatuhTempo = 0;
  let totalLunas = 0;
  let fakturJatuhTempoCount = 0;

  invoices.forEach(inv => {
    const totalPaid = inv.payments.reduce((sum, p) => sum + p.amount, 0);
    const remaining = Math.max(0, inv.totalAmount - totalPaid);
    const diffDays = diffCalendarDays(inv.dueDate);

    if (inv.status !== "PAID" && remaining > 0) {
      totalPiutang += remaining;
      if (diffDays !== null && diffDays < 0) {
        piutangJatuhTempo += remaining;
        fakturJatuhTempoCount++;
      }
    }
    
    // Calculate payments made this month
    inv.payments.forEach(p => {
      const pDate = parseLocalDate(p.date);
      if (pDate && isSameMonth(pDate, today)) {
        totalLunas += p.amount;
      }
    });
  });

  // Calculate Chart Data (last 6 months)
  const chartDataMap: Record<string, { month: string; pemasukan: number; tagihan: number }> = {};
  for (let i = 5; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    const m = format(d, "MMM yyyy", { locale: id });
    chartDataMap[m] = { month: m, pemasukan: 0, tagihan: 0 };
  }

  invoices.forEach(inv => {
    const invMonth = safeFormatDate(inv.date, "MMM yyyy", { locale: id }, "");
    if (invMonth && chartDataMap[invMonth]) {
      chartDataMap[invMonth].tagihan += inv.totalAmount;
    }

    inv.payments.forEach(p => {
      const pMonth = safeFormatDate(p.date, "MMM yyyy", { locale: id }, "");
      if (pMonth && chartDataMap[pMonth]) {
        chartDataMap[pMonth].pemasukan += p.amount;
      }
    });
  });

  const chartData = Object.values(chartDataMap);

  const containerVariants = {
    hidden: { opacity: 0 },
    show: {
      opacity: 1,
      transition: { staggerChildren: 0.1 }
    }
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 20 },
    show: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 300, damping: 24 } }
  };

  return (
    <motion.div 
      initial="hidden" 
      animate="show" 
      variants={containerVariants}
      className="space-y-6 md:space-y-8"
    >
      <div>
        <motion.h2 variants={itemVariants} className="text-2xl md:text-3xl font-extrabold text-gray-900 tracking-tight">Dashboard</motion.h2>
        <motion.p variants={itemVariants} className="text-sm md:text-base text-gray-500 mt-1">Ringkasan tagihan dan piutang Anda.</motion.p>
      </div>

      {/* KPI Cards */}
      {kpiLocked ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <Lock size={18} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-amber-950">
                Kartu Ringkasan KPI Dashboard Dinonaktifkan
              </h3>
              <p className="text-xs text-amber-800">
                {getBlockReason("DASHBOARD_KPI") === "permission"
                  ? "Bagian ringkasan KPI dibatasi oleh Superuser untuk akun Anda."
                  : "Bagian ringkasan KPI dikunci sementara oleh Developer."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => requestFeatureAccess("DASHBOARD_KPI", "Kartu Ringkasan KPI Dashboard")}
            className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-xs font-bold text-white transition-colors"
          >
            {getBlockReason("DASHBOARD_KPI") === "permission" ? "Lihat Info Izin" : "Buka / Aktivasi"}
          </button>
        </div>
      ) : (
        <motion.div variants={containerVariants} className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
        <motion.div variants={itemVariants} className="rounded-xl sm:rounded-2xl border border-gray-100 bg-white p-3.5 sm:p-5 md:p-6 shadow-sm relative overflow-hidden group">
          <div className="absolute -right-4 -top-4 w-20 h-20 sm:w-24 sm:h-24 bg-blue-50 rounded-full transition-transform group-hover:scale-150 duration-500 ease-out"></div>
          <div className="relative">
            <div className="flex items-center gap-2 sm:gap-2.5 text-blue-600 mb-1.5 sm:mb-2">
              <div className="w-7 h-7 sm:w-9 sm:h-9 p-1.5 sm:p-2 bg-blue-100 rounded-lg flex items-center justify-center shrink-0">
                <DollarSign size={16} className="sm:w-5 sm:h-5" />
              </div>
              <h3 className="font-semibold text-xs sm:text-sm text-gray-600 truncate">Total Piutang</h3>
            </div>
            <p className="text-sm sm:text-xl lg:text-2xl font-black text-gray-900 tracking-tight break-words">
              {formatCurrency(totalPiutang)}
            </p>
          </div>
        </motion.div>

        <motion.div variants={itemVariants} className="rounded-xl sm:rounded-2xl border border-gray-100 bg-white p-3.5 sm:p-5 md:p-6 shadow-sm relative overflow-hidden group">
          <div className="absolute -right-4 -top-4 w-20 h-20 sm:w-24 sm:h-24 bg-red-50 rounded-full transition-transform group-hover:scale-150 duration-500 ease-out"></div>
          <div className="relative">
            <div className="flex items-center gap-2 sm:gap-2.5 text-red-600 mb-1.5 sm:mb-2">
              <div className="w-7 h-7 sm:w-9 sm:h-9 p-1.5 sm:p-2 bg-red-100 rounded-lg flex items-center justify-center shrink-0">
                <AlertCircle size={16} className="sm:w-5 sm:h-5" />
              </div>
              <h3 className="font-semibold text-xs sm:text-sm text-gray-600 truncate">Jatuh Tempo</h3>
            </div>
            <p className="text-sm sm:text-xl lg:text-2xl font-black text-red-600 tracking-tight break-words">
              {formatCurrency(piutangJatuhTempo)}
            </p>
            <p className="text-[10px] sm:text-xs text-red-500 mt-1 font-medium">{fakturJatuhTempoCount} faktur lewat</p>
          </div>
        </motion.div>

        <motion.div variants={itemVariants} className="rounded-xl sm:rounded-2xl border border-gray-100 bg-white p-3.5 sm:p-5 md:p-6 shadow-sm relative overflow-hidden group">
          <div className="absolute -right-4 -top-4 w-20 h-20 sm:w-24 sm:h-24 bg-emerald-50 rounded-full transition-transform group-hover:scale-150 duration-500 ease-out"></div>
          <div className="relative">
            <div className="flex items-center gap-2 sm:gap-2.5 text-emerald-600 mb-1.5 sm:mb-2">
              <div className="w-7 h-7 sm:w-9 sm:h-9 p-1.5 sm:p-2 bg-emerald-100 rounded-lg flex items-center justify-center shrink-0">
                <TrendingUp size={16} className="sm:w-5 sm:h-5" />
              </div>
              <h3 className="font-semibold text-xs sm:text-sm text-gray-600 truncate">Pemasukan Bulan Ini</h3>
            </div>
            <p className="text-sm sm:text-xl lg:text-2xl font-black text-emerald-600 tracking-tight break-words">
              {formatCurrency(totalLunas)}
            </p>
          </div>
        </motion.div>

        <motion.div variants={itemVariants} className="rounded-xl sm:rounded-2xl border border-gray-100 bg-white p-3.5 sm:p-5 md:p-6 shadow-sm relative overflow-hidden group">
          <div className="absolute -right-4 -top-4 w-20 h-20 sm:w-24 sm:h-24 bg-purple-50 rounded-full transition-transform group-hover:scale-150 duration-500 ease-out"></div>
          <div className="relative">
            <div className="flex items-center gap-2 sm:gap-2.5 text-purple-600 mb-1.5 sm:mb-2">
              <div className="w-7 h-7 sm:w-9 sm:h-9 p-1.5 sm:p-2 bg-purple-100 rounded-lg flex items-center justify-center shrink-0">
                <CheckCircle2 size={16} className="sm:w-5 sm:h-5" />
              </div>
              <h3 className="font-semibold text-xs sm:text-sm text-gray-600 truncate">Total Faktur</h3>
            </div>
            <p className="text-sm sm:text-xl lg:text-2xl font-black text-gray-900 tracking-tight">
              {invoices.length} <span className="text-xs sm:text-sm font-normal text-gray-500">faktur</span>
            </p>
          </div>
        </motion.div>
      </motion.div>
      )}

      {/* Chart Section */}
      {chartLocked ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <Lock size={18} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-amber-950">
                Grafik Statistik Pemasukan vs Tagihan Dinonaktifkan
              </h3>
              <p className="text-xs text-amber-800">
                {getBlockReason("DASHBOARD_CHART") === "permission"
                  ? "Fitur grafik statistik dibatasi oleh Superuser untuk akun Anda."
                  : "Fitur grafik statistik dikunci sementara oleh Developer."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              requestFeatureAccess("DASHBOARD_CHART", "Grafik Statistik Pemasukan vs Tagihan")
            }
            className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-xs font-bold text-white transition-colors"
          >
            {getBlockReason("DASHBOARD_CHART") === "permission" ? "Lihat Info Izin" : "Buka / Aktivasi"}
          </button>
        </div>
      ) : (
      <motion.div variants={itemVariants} className="rounded-xl sm:rounded-2xl border border-gray-100 bg-white p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <h3 className="text-base sm:text-lg font-bold text-gray-900">Statistik Pemasukan vs Tagihan</h3>
          <div className="flex items-center gap-3 text-xs text-gray-500">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-emerald-500"></span>
              Pemasukan
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-red-500"></span>
              Tagihan
            </span>
          </div>
        </div>
        <div className="h-[220px] sm:h-[280px] md:h-[320px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
              <defs>
                <linearGradient id="colorPemasukan" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.3}/>
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                </linearGradient>
                <linearGradient id="colorTagihan" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#ef4444" stopOpacity={0.3}/>
                  <stop offset="95%" stopColor="#ef4444" stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
              <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#9ca3af' }} dy={8} />
              <YAxis 
                axisLine={false} 
                tickLine={false} 
                tick={{ fontSize: 11, fill: '#9ca3af' }}
                tickFormatter={(value) => {
                  if (value >= 1000000) return `${(value / 1000000).toFixed(0)}Jt`;
                  if (value >= 1000) return `${(value / 1000).toFixed(0)}Rb`;
                  return `${value}`;
                }}
                width={50}
              />
              <Tooltip 
                formatter={(value: number) => formatCurrency(value)}
                contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)' }}
              />
              <Area type="monotone" dataKey="pemasukan" name="Pemasukan" stroke="#10b981" strokeWidth={2.5} fillOpacity={1} fill="url(#colorPemasukan)" />
              <Area type="monotone" dataKey="tagihan" name="Tagihan" stroke="#ef4444" strokeWidth={2.5} fillOpacity={1} fill="url(#colorTagihan)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </motion.div>
      )}

    </motion.div>
  );
}

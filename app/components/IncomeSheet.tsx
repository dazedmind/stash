"use client";

import { useEffect, useState } from "react";
import { BsCash, BsCreditCard } from "react-icons/bs";
import { computeSubStashAllocations, formatCurrency } from "../lib/finance";
import { useApp } from "../lib/store";
import { getCutoffForDate, getCurrentCutoffPeriod, CutoffPeriod } from "../lib/cutoff";
import { StashSelectCard } from "./StashSelectCard";

interface IncomeSheetProps {
  open: boolean;
  onClose: () => void;
}

interface PayLaterInstallment {
  isPaid: number;
  amount: number;
  dueDate: string;
  title?: string;
}

interface PayLaterItem {
  id: string;
  totalAmount: number;
  monthlyPayment: number;
  interestRate?: number;
  dueDate: string;
  installments: PayLaterInstallment[];
}

export function IncomeSheet({ open, onClose }: IncomeSheetProps) {
  const { addIncomeAmount, monthlyIncome, categories, allSubcategories, salaryCutoffs } = useApp();
  const [allocationMode, setAllocationMode] = useState<"auto" | "manual">("auto");
  const [selectedSubId, setSelectedSubId] = useState<string>("");
  const [incomeSource, setIncomeSource] = useState<"digital" | "cash">("digital");
  const [amount, setAmount] = useState("");
  const [visible, setVisible] = useState(false);
  const [overflowSubId, setOverflowSubId] = useState<string>("");
  const [payLaterDue, setPayLaterDue] = useState(0);

  useEffect(() => {
    if (open) {
      setAmount(String(monthlyIncome));
      setAllocationMode("auto");
      setIncomeSource("digital");
      if (allSubcategories.length > 0) {
        setSelectedSubId(allSubcategories[0].id);
      }
      const savedOverflow = localStorage.getItem("global_overflow_sub_id") || allSubcategories[0]?.id || "";
      setOverflowSubId(savedOverflow);
      requestAnimationFrame(() => setVisible(true));

      // Fetch pay-later liabilities for the current cutoff period
      fetch("/api/pay-later")
        .then((r) => r.json())
        .then((data: { payLaters?: PayLaterItem[] }) => {
          const items: PayLaterItem[] = data.payLaters || [];
          const currentCutoff = getCurrentCutoffPeriod(salaryCutoffs);

          const cutoffMap = new Map<string, { cutoff: CutoffPeriod; totalDue: number }>();
          cutoffMap.set(currentCutoff.key, { cutoff: currentCutoff, totalDue: 0 });

          items.forEach((item) => {
            const totalWithInterest = Math.round(item.totalAmount * (1 + (item.interestRate || 0) / 100));
            const paidAmount = item.installments
              .filter((ins) => ins.isPaid === 1)
              .reduce((acc, ins) => acc + ins.amount, 0);
            const isFullyPaid = paidAmount >= totalWithInterest && item.installments.length > 0;
            if (isFullyPaid) return;

            const unpaid = item.installments
              .filter((ins) => ins.isPaid === 0)
              .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());

            const nextDueDate = unpaid.length > 0 ? String(unpaid[0].dueDate) : item.dueDate;
            const nextAmount = unpaid.length > 0 ? unpaid[0].amount : item.monthlyPayment;

            const cutoff = getCutoffForDate(nextDueDate, salaryCutoffs);
            const group = cutoffMap.get(cutoff.key) || { cutoff, totalDue: 0 };
            group.totalDue += nextAmount;
            cutoffMap.set(cutoff.key, group);
          });

          const sortedCutoffGroups = Array.from(cutoffMap.values()).sort(
            (a, b) => a.cutoff.startDate.getTime() - b.cutoff.startDate.getTime()
          );
          const activeDisplayGroup =
            (cutoffMap.get(currentCutoff.key)?.totalDue ?? 0) > 0
              ? cutoffMap.get(currentCutoff.key)!
              : sortedCutoffGroups.find((group) => group.totalDue > 0) || cutoffMap.get(currentCutoff.key)!;
          setPayLaterDue(activeDisplayGroup.totalDue);
        })
        .catch(() => setPayLaterDue(0));
    } else {
      setVisible(false);
    }
  }, [open, monthlyIncome, allSubcategories, salaryCutoffs]);

  if (!open) return null;

  const parsedAmount = Number.parseInt(amount.replace(/\D/g, ""), 10) || 0;
  const isValid = parsedAmount > 0 && (allocationMode === "auto" || !!selectedSubId);

  function handleSubmit() {
    if (!isValid) return;
    if (allocationMode === "auto") {
      addIncomeAmount(parsedAmount);
    } else {
      addIncomeAmount(parsedAmount, selectedSubId, incomeSource);
    }
    onClose();
  }

  // Calculate overflow breakdown per category
  let totalOverflowPool = 0;
  const categoryOverflows: Record<string, number> = {};

  categories.forEach((cat) => {
    const rawShare = Math.round(parsedAmount * (cat.percentage / 100));
    const subs = cat.subcategories;
    if (subs.length > 0 && rawShare > 0) {
      const { categoryOverflow } = computeSubStashAllocations(rawShare, subs);
      if (categoryOverflow > 0) {
        categoryOverflows[cat.id] = categoryOverflow;
        totalOverflowPool += categoryOverflow;
      }
    }
  });

  // Find which category contains the overflow sub-stash
  let targetOverflowCatId = "";
  if (overflowSubId) {
    const foundCat = categories.find((c) => c.subcategories.some((s) => s.id === overflowSubId));
    if (foundCat) targetOverflowCatId = foundCat.id;
  }
  if (!targetOverflowCatId && categories.length > 0) {
    targetOverflowCatId = categories[categories.length - 1].id;
  }

  // Find the Expenses category (case-insensitive match)
  const expensesCat = categories.find((c) =>
    c.name.toLowerCase().includes("expense") || c.name.toLowerCase().includes("liabilit")
  );

  const netAfterLiabilities = parsedAmount - payLaterDue;

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center" role="dialog" aria-modal="true">
      <button
        type="button"
        aria-label="Close"
        className={`absolute inset-0 bg-black/70 transition-opacity duration-200 ${
          visible ? "opacity-100" : "opacity-0"
        }`}
        onClick={onClose}
      />

      <div
        className={`relative w-full max-w-lg rounded-t-3xl bg-zinc-950 p-5 shadow-2xl transition-transform duration-200 ease-out ${
          visible ? "translate-y-0" : "translate-y-full"
        }`}
        style={{ paddingBottom: "calc(1.5rem + env(safe-area-inset-bottom, 0px))" }}
      >
        <div className="mx-auto mb-4 h-1 w-8 rounded-full bg-zinc-800" />

        <div className="flex items-center gap-2 text-emerald-400">
          <h2 className="text-xl font-semibold text-zinc-100">Add Income</h2>
        </div>

        {/* Allocation Mode Selector */}
        <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl bg-zinc-900/60 p-1">
          <button
            type="button"
            onClick={() => setAllocationMode("auto")}
            className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
              allocationMode === "auto"
                ? "bg-emerald-500 text-zinc-950 font-bold"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Auto-Allocate Split
          </button>
          <button
            type="button"
            onClick={() => setAllocationMode("manual")}
            className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
              allocationMode === "manual"
                ? "bg-emerald-500 text-zinc-950 font-bold"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Specific Stash Only
          </button>
        </div>

        {/* Amount Input */}
        <label className="mt-4 block text-center">
          <span className="text-xs text-zinc-400 font-medium">Income Amount</span>
          <div className="relative mt-2 transition-transform duration-300 focus-within:scale-[1.02]">
            <span className="pointer-events-none absolute left-6 top-1/2 -translate-y-1/2 text-3xl font-bold text-zinc-500">
              ₱
            </span>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              value={amount ? Number(amount).toLocaleString("en-US") : ""}
              placeholder="0"
              onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
              style={{ fontSize: "2rem", fontWeight: 800 }}
              className="w-full rounded-2xl bg-zinc-900 py-2 px-14 text-center tabular-nums text-emerald-400 outline-none transition-colors focus:bg-zinc-800/80 focus:ring-2 focus:ring-emerald-500/30"
            />
          </div>
        </label>

        {/* Manual Target Stash Selector */}
        {allocationMode === "manual" && (
          <div className="mt-4">
            <StashSelectCard
              dropUp
              label="Target Sub-stash"
              selectedSubId={selectedSubId}
              categories={categories}
              onSelect={(newSub) => setSelectedSubId(newSub)}
            />
            <div className="mt-3">
              <span className="text-xs font-medium text-zinc-400">Deposit to</span>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setIncomeSource("digital")}
                  className={`min-h-[40px] rounded-xl text-xs font-medium transition-colors ${
                    incomeSource === "digital"
                      ? "border border-zinc-700 bg-zinc-800 font-semibold text-zinc-100"
                      : "bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <span className="flex items-center justify-center gap-1">
                    <BsCreditCard className="h-4 w-4" />
                    Digital ({formatCurrency(allSubcategories.find((sub) => sub.id === selectedSubId)?.digital || 0)})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setIncomeSource("cash")}
                  className={`min-h-[40px] rounded-xl text-xs font-medium transition-colors ${
                    incomeSource === "cash"
                      ? "border border-zinc-700 bg-zinc-800 font-semibold text-zinc-100"
                      : "bg-zinc-900/60 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <span className="flex items-center justify-center gap-1">
                    <BsCash className="h-4 w-4" />
                    Cash ({formatCurrency(allSubcategories.find((sub) => sub.id === selectedSubId)?.cash || 0)})
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Breakdown Preview for Auto Mode */}
        {allocationMode === "auto" && (
          <div className="mt-4 rounded-xl bg-zinc-900/60 p-3">
            <span className="text-xs font-medium text-zinc-400">Allocation Breakdown</span>
            <div className="mt-2 space-y-1.5 text-xs">
              {categories.map((cat) => {
                const rawShare = Math.round(parsedAmount * (cat.percentage / 100));
                const catOverflowSubtracted = categoryOverflows[cat.id] || 0;
                const isTargetOverflow = cat.id === targetOverflowCatId && totalOverflowPool > 0;
                const catOverflowAdded = isTargetOverflow ? totalOverflowPool : 0;
                
                // Detect if this is the Expenses category to append PayLater liabilities
                const isExpensesCat =
                expensesCat?.id === cat.id ||
                cat.name.toLowerCase().includes("expense");
                // cat.name.toLowerCase().includes("liabilit");
                
                const netShare = rawShare - catOverflowSubtracted + catOverflowAdded - (isExpensesCat ? payLaterDue : 0);
                
                return (
                  <div key={cat.id} className="space-y-1">
                    <div className="flex justify-between items-center text-zinc-300 font-semibold">
                      <span>
                        {cat.name} ({cat.percentage}%)
                      </span>
                      <span className="tabular-nums font-mono text-zinc-100">
                        {formatCurrency(netShare)}
                      </span>
                    </div>

                    {/* Overflow added (target stash) — light grey, keep +/- symbol */}
                    {catOverflowAdded > 0 && (
                      <div className="flex justify-between items-center pl-3 text-zinc-500 font-medium text-[11px]">
                        <span>Overflow</span>
                        <span className="tabular-nums font-mono">
                          + {formatCurrency(catOverflowAdded)}
                        </span>
                      </div>
                    )}

                    {/* PayLater liabilities — shown under Expenses */}
                    {isExpensesCat && payLaterDue > 0 && (
                      <div className="flex justify-between items-center pl-3 text-zinc-500 font-medium text-[11px]">
                        <span>PayLater (next cutoff)</span>
                        <span className="tabular-nums font-mono">
                          - {formatCurrency(payLaterDue)}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Net after liabilities — only when paylater has a value */}
              {payLaterDue > 0 && (
                <div className="mt-2 pt-2 border-t border-zinc-800/50 flex justify-between items-center">
                  <span className="text-zinc-400 font-medium">Net after bills</span>
                  <span className={`tabular-nums font-mono font-bold text-xs ${netAfterLiabilities < 0 ? "text-rose-400" : "text-zinc-300"}`}>
                    {formatCurrency(netAfterLiabilities)}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Deposit Button */}
        <button
          type="button"
          disabled={!isValid}
          onClick={handleSubmit}
          className="mt-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 text-sm font-bold text-zinc-950 transition-all hover:bg-emerald-400 active:scale-[0.99] disabled:opacity-30"
        >
          Deposit
        </button>
      </div>
    </div>
  );
}

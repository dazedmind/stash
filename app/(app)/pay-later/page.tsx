"use client";

import { useCallback, useEffect, useState } from "react";
import { BsCheckLg, BsChevronDown, BsCreditCard2Back, BsPlusLg, BsX } from "react-icons/bs";
import Link from "next/link";
import { AddPayLaterModal } from "../../components/AddPayLaterModal";
import { PayLaterCardItem, PayLaterDetailModal } from "../../components/PayLaterDetailModal";
import { TransactionHistoryModal } from "../../components/TransactionHistoryModal";
import { formatCurrency } from "../../lib/finance";
import { useApp } from "../../lib/store";
import { getCutoffForDate, getCurrentCutoffPeriod } from "../../lib/cutoff";

export default function PayLaterPage() {
  const { salaryCutoffs, subscriptions } = useApp();
  const [payLaters, setPayLaters] = useState<PayLaterCardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<PayLaterCardItem | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [isPaidCollapsed, setIsPaidCollapsed] = useState(true); // Default collapsed for cleaner UI
  const [paymentBreakdownOpen, setPaymentBreakdownOpen] = useState(false);

  const fetchPayLaters = useCallback(async () => {
    try {
      const res = await fetch("/api/pay-later");
      if (res.ok) {
        const data = await res.json();
        if (data.payLaters) {
          setPayLaters(data.payLaters);
          // If modal is currently open for a specific item, update its state
          setSelectedItem((current) => {
            if (!current) return null;
            return data.payLaters.find((p: PayLaterCardItem) => p.id === current.id) || null;
          });
        }
      }
    } catch (err) {
      console.error("Fetch pay laters error:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPayLaters();
  }, [fetchPayLaters]);

  function checkIsFullyPaid(item: PayLaterCardItem) {
    const totalWithInterest = Math.round(item.totalAmount * (1 + (item.interestRate || 0) / 100));
    const paidAmount = item.installments
      .filter((ins) => ins.isPaid === 1)
      .reduce((acc, ins) => acc + ins.amount, 0);
    const remaining = Math.max(0, totalWithInterest - paidAmount);
    return remaining === 0 && item.installments.length > 0;
  }

  const activePayLaters = payLaters.filter((item) => !checkIsFullyPaid(item));
  const paidPayLaters = payLaters.filter((item) => checkIsFullyPaid(item));

  const currentCutoff = getCurrentCutoffPeriod(salaryCutoffs);
  const nextCutoffDate = new Date(currentCutoff.endDate);
  nextCutoffDate.setDate(nextCutoffDate.getDate() + 1);
  nextCutoffDate.setHours(0, 0, 0, 0);
  const nextCutoff = getCutoffForDate(nextCutoffDate, salaryCutoffs);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  function toLocalDate(dueDate: string | Date) {
    const dueDateText = String(dueDate);
    const date = new Date(
      /^\d{4}-\d{2}-\d{2}/.test(dueDateText)
        ? `${dueDateText.slice(0, 10)}T00:00:00`
        : dueDateText
    );
    date.setHours(0, 0, 0, 0);
    return date;
  }

  function isPastDue(dueDate: string | Date) {
    return toLocalDate(dueDate) < today;
  }

  function isDueByNextCutoff(dueDate: string | Date) {
    const due = toLocalDate(dueDate);
    return due >= today && due <= nextCutoff.endDate;
  }

  function getItemPayments(item: PayLaterCardItem) {
    const unpaid = (item.installments || [])
      .filter((ins) => ins.isPaid === 0)
      .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());

    if (unpaid.length === 0) {
      if (!isPastDue(item.dueDate) && !isDueByNextCutoff(item.dueDate)) return [];
      return [{
        id: `${item.id}-next`,
        dueDate: item.dueDate,
        amount: item.monthlyPayment,
        title: "Next Payment",
      }];
    }

    const selected = unpaid.filter(
      (installment) => isPastDue(installment.dueDate) || isDueByNextCutoff(installment.dueDate)
    );

    return selected.map((installment) => ({
      id: installment.id,
      dueDate: String(installment.dueDate),
      amount: installment.amount,
      title: installment.title,
    }));
  }

  // Total Owed = (Total Original Owed with Interest) - (Total Amount Paid)
  const totalOriginalOwed = payLaters.reduce((sum, item) => {
    const totalWithInterest = Math.round(item.totalAmount * (1 + (item.interestRate || 0) / 100));
    return sum + totalWithInterest;
  }, 0);

  const totalPaid = payLaters.reduce((sum, item) => {
    const paidAmount = (item.installments || [])
      .filter((ins) => ins.isPaid === 1)
      .reduce((acc, ins) => acc + ins.amount, 0);
    return sum + paidAmount;
  }, 0);

  const totalOwed = Math.max(0, totalOriginalOwed - totalPaid);

  const installmentPayments = activePayLaters.flatMap((item) =>
    getItemPayments(item).map((payment) => ({
      ...payment,
      name: item.name,
    }))
  );

  const paymentBreakdown = [
    ...installmentPayments.map((payment) => ({
      id: `installment-${payment.id}`,
      name: payment.name,
      description: payment.title || "Next installment",
      dueDate: payment.dueDate,
      amount: payment.amount,
      type: "Installment" as const,
    })),
    ...subscriptions.flatMap((subscription) => {
      if (!isPastDue(subscription.billingDate) && !isDueByNextCutoff(subscription.billingDate)) return [];

      return [{
        id: `subscription-${subscription.id}`,
        name: subscription.name,
        description: `${subscription.billingCycle} subscription`,
        dueDate: subscription.billingDate,
        amount: subscription.amount,
        type: "Subscription" as const,
      }];
    }),
  ].sort((a, b) => toLocalDate(a.dueDate).getTime() - toLocalDate(b.dueDate).getTime());
  const activeCutoffTotalDue = paymentBreakdown.reduce((total, payment) => total + payment.amount, 0);

  function renderCard(item: PayLaterCardItem) {
    const totalWithInterest = Math.round(item.totalAmount * (1 + (item.interestRate || 0) / 100));
    const paidCount = item.installments.filter((ins) => ins.isPaid === 1).length;
    const totalCount = item.installments.length;
    const paidAmount = item.installments
      .filter((ins) => ins.isPaid === 1)
      .reduce((acc, ins) => acc + ins.amount, 0);

    const remaining = Math.max(0, totalWithInterest - paidAmount);
    const progressPct = totalCount > 0 ? Math.round((paidCount / totalCount) * 100) : 0;

    return (
      <article
        key={item.id}
        onClick={() => setSelectedItem(item)}
        className="group cursor-pointer rounded-2xl bg-zinc-900/60 p-4 transition-all duration-200 hover:bg-zinc-900 active:scale-[0.99] border border-zinc-800/30"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-zinc-950 font-bold text-emerald-400">
              <BsCreditCard2Back className="h-5 w-5" />
            </div>

            <div className="min-w-0 flex-1">
              <h3 className="truncate font-semibold text-base text-zinc-100">
                {item.name}
              </h3>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-400">
                <span>{item.frequency}</span>
                <span>•</span>
                <span>
                  {item.months} {item.months === 1 ? "Payment" : "Months"}
                </span>
              </div>
            </div>
          </div>

          <div className="text-right shrink-0">
            <p className="text-base font-bold tabular-nums text-rose-400">
              {formatCurrency(remaining)}
            </p>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              {formatCurrency(item.monthlyPayment)} / {item.frequency === "Weekly" ? "wk" : "mo"}
            </p>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="mt-3.5 pt-3 border-t border-zinc-800/40">
          <div className="flex items-center justify-between text-[11px] font-medium text-zinc-400">
            <span>Payment Progress</span>
            <span className="text-zinc-400 font-mono">
              {paidCount} / {totalCount} paid
            </span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-950">
            <div
              className="h-full bg-emerald-500 rounded-full transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </article>
    );
  }

  return (
    <>
      <div className="animate-fade-in space-y-4 px-4 py-4">
        {/* Header */}
        <header className="flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">
              LIABILITIES
            </span>
            <h1 className="text-xl font-bold tracking-tight text-zinc-100">Pay Later</h1>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAddModalOpen(true)}
              className="flex min-h-[36px] items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-zinc-950 transition-all hover:bg-emerald-400 active:scale-95 shadow-xs"
            >
              <BsPlusLg className="h-3.5 w-3.5" />
              Add PayLater
            </button>
          </div>
        </header>

        {/* Financial Summary */}
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-zinc-900/60 p-4 border border-zinc-800/30">
            <p className="text-xs text-zinc-500 font-medium">Total Owed</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-zinc-100">
              {formatCurrency(totalOwed)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPaymentBreakdownOpen(true)}
            aria-haspopup="dialog"
            aria-label={`Payment next cutoff ${nextCutoff.shortLabel}: ${formatCurrency(activeCutoffTotalDue)}. View breakdown`}
            className="rounded-2xl border border-zinc-800/30 bg-zinc-900/60 p-4 text-left transition-colors hover:bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <span className="flex items-center justify-between gap-2 text-xs font-medium text-zinc-500">
              Payment Next Cutoff
              <BsChevronDown className="h-3.5 w-3.5 -rotate-90 text-zinc-500" />
            </span>
            <span className="mt-1 flex items-end gap-2 text-xl font-bold tabular-nums text-zinc-100">
              {formatCurrency(activeCutoffTotalDue)}
              <span className="rounded border border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-bold text-emerald-400">
                {nextCutoff.shortLabel}
              </span>
            </span>
          </button>
        </div>

        {/* Subscriptions Link */}
        <div className="mt-2">
          <Link
            href="/pay-later/subscriptions"
            className="flex items-center justify-between rounded-2xl bg-zinc-900/40 px-4 py-3.5 transition-all hover:bg-zinc-900/60 active:scale-[0.99] border border-zinc-800/30"
          >
            <div className="flex items-center gap-3">
              <span className="text-sm font-bold text-zinc-100">Subscriptions</span>
            </div>
            <BsChevronDown className="h-4 w-4 -rotate-90 text-zinc-400" />
          </Link>
        </div>

        {/* Active Cards List */}
        <section className="space-y-3">
          {loading ? (
            <div className="py-8 text-center text-xs text-zinc-500">Loading Pay Later items…</div>
          ) : activePayLaters.length === 0 ? (
            <div className="rounded-2xl bg-zinc-900/40 p-6 text-center">
              <BsCreditCard2Back className="mx-auto h-7 w-7 text-zinc-600" />
              <p className="mt-2 font-semibold text-xs text-zinc-300">No active Pay Later cards</p>
              <p className="mt-1 text-[11px] text-zinc-500">
                Track your credit cards, Shopee PayLater, or installment debts.
              </p>
              <button
                type="button"
                onClick={() => setAddModalOpen(true)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-zinc-950 hover:bg-emerald-400"
              >
                <BsPlusLg className="h-3.5 w-3.5" /> Add Pay Later
              </button>
            </div>
          ) : (
            activePayLaters.map((item) => renderCard(item))
          )}

          {/* Collapsible Paid Section (Default Collapsed) */}
          {paidPayLaters.length > 0 && (
            <div className="pt-3 space-y-3">
              <button
                type="button"
                onClick={() => setIsPaidCollapsed(!isPaidCollapsed)}
                className="flex w-full items-center justify-between rounded-xl bg-zinc-900/40 px-4 py-3 text-xs font-bold text-zinc-400 hover:text-zinc-200 transition-colors border border-zinc-800/30"
              >
                <div className="flex items-center gap-2">
                  <span>Paid ({paidPayLaters.length})</span>
                </div>
                <BsChevronDown
                  className={`h-4 w-4 text-zinc-400 transition-transform duration-200 ${
                    isPaidCollapsed ? "" : "rotate-180"
                  }`}
                />
              </button>

              {!isPaidCollapsed && (
                <div className="space-y-3 animate-fade-in">
                  {paidPayLaters.map((item) => {
                    const paidCount = item.installments.length;

                    return (
                      <article
                        key={item.id}
                        onClick={() => setSelectedItem(item)}
                        className="group cursor-pointer rounded-2xl bg-zinc-900/30 p-4 transition-all duration-200 hover:bg-zinc-900/60 active:scale-[0.99] border border-zinc-800/20"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400 font-bold">
                              <BsCheckLg className="h-5 w-5" />
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <h3 className="truncate font-semibold text-base text-zinc-400 line-through">
                                  {item.name}
                                </h3>
                                <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                                  PAID
                                </span>
                              </div>
                              <p className="text-xs text-zinc-500 mt-0.5">
                                {paidCount} payments completed
                              </p>
                            </div>
                          </div>

                          <div className="text-right">
                            <p className="text-base font-bold tabular-nums text-zinc-500 line-through">
                              ₱0
                            </p>
                            <p className="text-[11px] text-emerald-400 font-semibold mt-0.5">
                              Fully Settled
                            </p>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {paymentBreakdownOpen && (
        <div className="fixed inset-0 z-60 flex items-end justify-center" role="dialog" aria-modal="true" aria-labelledby="payment-breakdown-title">
          <button
            type="button"
            aria-label="Close payment breakdown"
            className="absolute inset-0 bg-black/70"
            onClick={() => setPaymentBreakdownOpen(false)}
          />
          <section
            className="relative max-h-[85vh] w-full max-w-lg overflow-hidden rounded-t-3xl border border-zinc-800 bg-zinc-950 shadow-2xl"
            style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
          >
            <div className="mx-auto mt-3 h-1 w-8 rounded-full bg-zinc-800" />
            <div className="flex items-start justify-between px-5 pb-4 pt-5">
              <div>
                <h2 id="payment-breakdown-title" className="text-lg font-bold text-zinc-100">
                  Payment Breakdown
                </h2>
                <p className="mt-1 text-xs font-medium text-emerald-400">
                  {nextCutoff.shortLabel} Cutoff
                </p>
              </div>
              <button
                type="button"
                aria-label="Close payment breakdown"
                onClick={() => setPaymentBreakdownOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-900 text-zinc-400 transition-colors hover:text-zinc-100"
              >
                <BsX className="h-5 w-5" />
              </button>
            </div>

            <div className="max-h-[55vh] space-y-2 overflow-y-auto px-5 pb-4">
              {paymentBreakdown.length === 0 ? (
                <p className="rounded-xl bg-zinc-900/60 px-4 py-6 text-center text-sm text-zinc-500">
                  No payments are scheduled for this cutoff.
                </p>
              ) : (
                paymentBreakdown.map((payment) => (
                  <article key={payment.id} className="flex items-center justify-between gap-4 rounded-xl bg-zinc-900/60 px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-zinc-100">{payment.name}</p>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        {payment.type} · {payment.description}
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-500">
                        Due {new Date(payment.dueDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-bold tabular-nums text-zinc-100">
                      {formatCurrency(payment.amount)}
                    </span>
                  </article>
                ))
              )}
            </div>

            <div className="border-t border-zinc-800 px-5 py-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-zinc-400">Total due</span>
                <span className="text-lg font-bold tabular-nums text-zinc-100">
                  {formatCurrency(activeCutoffTotalDue)}
                </span>
              </div>
            </div>
          </section>
        </div>
      )}

      <AddPayLaterModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onSuccess={fetchPayLaters}
      />

      <PayLaterDetailModal
        item={selectedItem}
        open={!!selectedItem}
        onClose={() => setSelectedItem(null)}
        onRefresh={fetchPayLaters}
      />

      <TransactionHistoryModal open={historyOpen} onClose={() => setHistoryOpen(false)} />
    </>
  );
}

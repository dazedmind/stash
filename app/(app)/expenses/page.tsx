"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BsArrowLeft,
  BsCash,
  BsCreditCard,
  BsDashLg,
  BsFilter,
  BsPlusLg,
  BsSearch,
  BsTag,
  BsWallet2,
} from "react-icons/bs";
import { ExpenseRecordCard } from "../../components/ExpenseRecordCard";
import { ExpenseSheet } from "../../components/ExpenseSheet";
import { EXPENSE_TAGS, getExpenseTag } from "../../lib/expenseTags";
import { formatCurrency } from "../../lib/finance";

interface ExpenseLogItem {
  id: string;
  amount: number;
  source: string | null;
  tag: string | null;
  description: string | null;
  subCategoryName: string | null;
  createdAt: string;
}

type ExpenseDateRange = "week" | "month" | "year" | "all";

export default function ExpensesPage() {
  const [expenses, setExpenses] = useState<ExpenseLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedTagFilter, setSelectedTagFilter] = useState<string>("all");
  const [selectedDateRange, setSelectedDateRange] = useState<ExpenseDateRange>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expenseSheetOpen, setExpenseSheetOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseLogItem | null>(null);
  const [editingTag, setEditingTag] = useState("other");
  const [savingTag, setSavingTag] = useState(false);

  const fetchExpenses = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/finance/transactions?limit=100");
      const data = await res.json();
      if (data.transactions) {
        const onlyExpenses = data.transactions.filter(
          (t: any) => t.type === "expense"
        );
        setExpenses(onlyExpenses);
      }
    } catch (err) {
      console.error("Fetch expenses error:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchExpenses();
  }, [fetchExpenses]);

  function startEditingTag(item: ExpenseLogItem) {
    setEditingExpense(item);
    setEditingTag(getExpenseTag(item.tag).id);
  }

  async function saveExpenseTag() {
    if (!editingExpense || savingTag) return;
    setSavingTag(true);

    try {
      const res = await fetch("/api/finance/transactions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transactionId: editingExpense.id, tag: editingTag }),
      });

      if (res.ok) {
        setExpenses((prev) =>
          prev.map((item) => item.id === editingExpense.id ? { ...item, tag: editingTag } : item)
        );
        setEditingExpense(null);
      }
    } catch (err) {
      console.error("Update expense tag error:", err);
    } finally {
      setSavingTag(false);
    }
  }

  const thisMonthSpent = useMemo(() => {
    const now = new Date();
    let monthSum = 0;
    expenses.forEach((item) => {
      const d = new Date(item.createdAt);
      if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) {
        monthSum += item.amount;
      }
    });

    return monthSum;
  }, [expenses]);

  const dateFilteredExpenses = useMemo(() => {
    if (selectedDateRange === "all") return expenses;

    const now = new Date();
    const rangeStart = new Date(now);
    rangeStart.setHours(0, 0, 0, 0);

    if (selectedDateRange === "week") {
      const daysSinceMonday = (rangeStart.getDay() + 6) % 7;
      rangeStart.setDate(rangeStart.getDate() - daysSinceMonday);
    } else if (selectedDateRange === "month") {
      rangeStart.setDate(1);
    } else {
      rangeStart.setMonth(0, 1);
    }

    return expenses.filter((item) => {
      const createdAt = new Date(item.createdAt);
      return createdAt >= rangeStart && createdAt <= now;
    });
  }, [expenses, selectedDateRange]);

  const categorySpending = useMemo(() => {
    const categoryTotals = new Map<string, { tag: ReturnType<typeof getExpenseTag>; amount: number }>();

    dateFilteredExpenses.forEach((item) => {
      const tagId = item.tag?.toLowerCase().trim() || "other";
      const tag = getExpenseTag(tagId);
      const category = categoryTotals.get(tag.id) || { tag, amount: 0 };
      category.amount += item.amount;
      categoryTotals.set(tag.id, category);
    });

    return Array.from(categoryTotals.values()).sort((a, b) => b.amount - a.amount);
  }, [dateFilteredExpenses]);

  // Filtered expense records
  const filteredExpenses = useMemo(() => {
    return dateFilteredExpenses.filter((item) => {
      // Tag filter
      if (selectedTagFilter !== "all") {
        const itemTag = item.tag?.toLowerCase() || "other";
        if (itemTag !== selectedTagFilter) return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase().trim();
        const noteMatch = item.description?.toLowerCase().includes(query);
        const stashMatch = item.subCategoryName?.toLowerCase().includes(query);
        const tagObj = getExpenseTag(item.tag);
        const tagMatch = tagObj.label.toLowerCase().includes(query);
        if (!noteMatch && !stashMatch && !tagMatch) return false;
      }

      return true;
    });
  }, [dateFilteredExpenses, selectedTagFilter, searchQuery]);

  // Group by date header
  const groupedExpenses = useMemo(() => {
    const groups: { dateHeader: string; items: ExpenseLogItem[] }[] = [];
    const map = new Map<string, ExpenseLogItem[]>();

    filteredExpenses.forEach((item) => {
      const d = new Date(item.createdAt);
      const today = new Date();
      const yesterday = new Date(today);
      yesterday.setDate(today.getDate() - 1);

      let dateHeader = d.toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: d.getFullYear() !== today.getFullYear() ? "numeric" : undefined,
      });

      if (d.toDateString() === today.toDateString()) {
        dateHeader = "Today";
      } else if (d.toDateString() === yesterday.toDateString()) {
        dateHeader = "Yesterday";
      }

      if (!map.has(dateHeader)) {
        map.set(dateHeader, []);
        groups.push({ dateHeader, items: map.get(dateHeader)! });
      }
      map.get(dateHeader)!.push(item);
    });

    return groups;
  }, [filteredExpenses]);

  return (
    <>
      <div className="animate-fade-in space-y-4 px-4 py-4">
        {/* Header */}
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-900 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors"
            >
              <BsArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">
                EXPENSES
              </span>
              <h1 className="text-xl font-bold tracking-tight text-zinc-100">
                All Expenses
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setExpenseSheetOpen(true)}
            className="flex min-h-[36px] items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-zinc-950 transition-all hover:bg-emerald-400 active:scale-95 shadow-xs"
          >
            <BsPlusLg className="h-3.5 w-3.5" />
            Add Expense
          </button>
        </header>

        {/* Summary Metric Cards */}
        <div className="space-y-2">
          <div className="rounded-2xl bg-zinc-900/60 p-4 border border-zinc-800/30">
            <p className="text-xs text-zinc-400 font-medium">This Month</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-zinc-100">
              {formatCurrency(thisMonthSpent)}
            </p>
            <p className="mt-1 text-[10px] text-zinc-500 font-medium">
              Current calendar month
            </p>
          </div>
          <section className="rounded-2xl border border-zinc-800/30 bg-zinc-900/60 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-xs font-semibold text-zinc-300">Spend by Category</h2>
              </div>
              {categorySpending[0] && (
                <span className="shrink-0 rounded-lg bg-emerald-500/10 px-2 py-1 text-[10px] font-bold text-emerald-400">
                  Highest: {categorySpending[0].tag.label} · {formatCurrency(categorySpending[0].amount)}
                </span>
              )}
            </div>

            <div className="mt-3 grid grid-cols-4 gap-1 rounded-xl bg-zinc-950/60 p-1">
              {([
                ["week", "This week"],
                ["month", "This month"],
                ["year", "This year"],
                ["all", "All time"],
              ] as const).map(([range, label]) => (
                <button
                  key={range}
                  type="button"
                  aria-pressed={selectedDateRange === range}
                  onClick={() => setSelectedDateRange(range)}
                  className={`min-h-8 rounded-lg px-1 text-[10px] font-semibold transition-colors ${
                    selectedDateRange === range
                      ? "bg-zinc-800 text-zinc-100"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {loading ? (
              <p className="mt-4 text-xs text-zinc-500">Loading categories...</p>
            ) : categorySpending.length === 0 ? (
              <p className="mt-4 text-xs text-zinc-500">No expenses in this date range.</p>
            ) : (
              <div className="mt-4 flex items-end gap-2 overflow-x-auto pb-1 scrollbar-none">
                {categorySpending.map(({ tag, amount: categoryAmount }) => {
                  const Icon = tag.icon;
                  const maxAmount = categorySpending[0].amount;

                  return (
                    <div key={tag.id} className="flex min-w-14 flex-1 flex-col items-center gap-1">
                      <span
                        title={formatCurrency(categoryAmount)}
                        className={`max-w-full truncate whitespace-nowrap text-[9px] font-mono font-semibold tabular-nums ${tag.color}`}
                      >
                        {formatCurrency(categoryAmount)}
                      </span>
                      <div
                        role="meter"
                        aria-label={`${tag.label}: ${formatCurrency(categoryAmount)}`}
                        aria-valuemin={0}
                        aria-valuemax={maxAmount}
                        aria-valuenow={categoryAmount}
                        className="flex h-16 w-full items-end overflow-hidden rounded-t-md"
                      >
                        <div
                          className={`w-full rounded-t-md ${tag.barColor}`}
                          style={{ height: `${Math.max(4, (categoryAmount / maxAmount) * 100)}%` }}
                        />
                      </div>
                      <span title={tag.label} className="w-full truncate text-center text-[9px] font-medium text-zinc-400">
                        {tag.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Search Bar */}
        <div className="relative">
          <BsSearch className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 h-3.5 w-3.5" />
          <input
            type="text"
            placeholder="Search note, stash, or tag..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="min-h-[42px] w-full rounded-xl bg-zinc-900/80 pl-9 pr-3 text-xs text-zinc-100 outline-none focus:ring-1 focus:ring-emerald-500/50 border border-zinc-800/40 placeholder:text-zinc-500"
          />
        </div>

        {/* Tag Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          <button
            type="button"
            onClick={() => setSelectedTagFilter("all")}
            className={`min-h-[32px] shrink-0 rounded-xl px-3 text-xs font-semibold transition-all ${
              selectedTagFilter === "all"
                ? "bg-emerald-500 text-zinc-950 font-bold shadow-xs"
                : "bg-zinc-900 text-zinc-400 hover:text-zinc-200 border border-zinc-800/40"
            }`}
          >
            All Tags
          </button>
          {EXPENSE_TAGS.map((tag) => {
            const Icon = tag.icon;
            const isSelected = selectedTagFilter === tag.id;

            return (
              <button
                key={tag.id}
                type="button"
                onClick={() => setSelectedTagFilter(tag.id)}
                className={`flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-all ${
                  isSelected
                    ? `${tag.bgBadge} ${tag.borderBadge} border font-bold shadow-xs scale-[1.02]`
                    : "bg-zinc-900 text-zinc-400 hover:text-zinc-200 border border-zinc-800/40"
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 ${
                    isSelected ? tag.color : "text-zinc-500"
                  }`}
                />
                <span>{tag.label}</span>
              </button>
            );
          })}
        </div>

        {/* Expense Log List */}
        <section className="space-y-4">
          {loading ? (
            <div className="py-12 text-center text-xs text-zinc-500">
              Loading expense logs...
            </div>
          ) : filteredExpenses.length === 0 ? (
            <div className="rounded-2xl bg-zinc-900/40 p-8 text-center border border-zinc-800/30">
              <BsTag className="mx-auto h-8 w-8 text-zinc-600" />
              <p className="mt-2 font-semibold text-xs text-zinc-300">
                No expenses found
              </p>
              <p className="mt-1 text-[11px] text-zinc-500">
                {selectedTagFilter !== "all" || searchQuery
                  ? "Try adjusting your filters or search."
                  : "Subtract your first expense to begin tracking."}
              </p>
              <button
                type="button"
                onClick={() => setExpenseSheetOpen(true)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-zinc-950 hover:bg-emerald-400"
              >
                <BsPlusLg className="h-3.5 w-3.5" /> Add Expense
              </button>
            </div>
          ) : (
            groupedExpenses.map((group) => {
              const groupTotal = group.items.reduce(
                (sum, item) => sum + item.amount,
                0
              );

              return (
                <div key={group.dateHeader} className="space-y-2">
                  <div className="flex items-center justify-between px-1 text-xs">
                    <span className="font-bold text-zinc-400">
                      {group.dateHeader}
                    </span>
                    <span className="font-semibold tabular-nums text-zinc-400 text-[11px]">
                      -{formatCurrency(groupTotal)}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {group.items.map((item) => (
                      <ExpenseRecordCard
                        key={item.id}
                        transaction={{ ...item, type: "expense" }}
                        onEditTag={() => startEditingTag(item)}
                      />
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </section>
      </div>

      <ExpenseSheet
        open={expenseSheetOpen}
        onClose={() => {
          setExpenseSheetOpen(false);
          fetchExpenses();
        }}
      />

      {editingExpense && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center" role="dialog" aria-modal="true" aria-labelledby="edit-expense-tag-title">
          <button
            type="button"
            aria-label="Close tag editor"
            className="absolute inset-0 bg-black/70"
            onClick={() => setEditingExpense(null)}
          />
          <section className="relative w-full max-w-lg rounded-t-3xl bg-zinc-950 p-5 shadow-2xl">
            <div className="mx-auto mb-4 h-1 w-8 rounded-full bg-zinc-800" />
            <h2 id="edit-expense-tag-title" className="text-lg font-bold text-zinc-100">
              Edit Expense Tag
            </h2>
            <p className="mt-1 truncate text-xs text-zinc-400">{editingExpense.description || "Expense"}</p>
            <label className="mt-4 block">
              <span className="text-xs font-medium text-zinc-400">Tag</span>
              <select
                value={editingTag}
                onChange={(event) => setEditingTag(event.target.value)}
                className="mt-1.5 min-h-11 w-full rounded-xl bg-zinc-900 px-3 text-sm text-zinc-100 outline-none focus:ring-1 focus:ring-emerald-500"
              >
                {EXPENSE_TAGS.map((tag) => (
                  <option key={tag.id} value={tag.id}>{tag.label}</option>
                ))}
              </select>
            </label>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEditingExpense(null)}
                className="min-h-11 rounded-xl bg-zinc-900 text-sm font-semibold text-zinc-300 hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveExpenseTag}
                disabled={savingTag}
                className="min-h-11 rounded-xl bg-emerald-500 text-sm font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {savingTag ? "Saving..." : "Save Tag"}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

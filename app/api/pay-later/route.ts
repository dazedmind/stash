import { db } from "@/db";
import { payLaterInstallments, payLaters } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { generateId, getAuthenticatedUser } from "@/app/lib/auth";

export async function GET(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);

    if (!user) {
      return Response.json({ payLaters: [] });
    }

    const items = await db
      .select()
      .from(payLaters)
      .where(eq(payLaters.userId, user.id));

    const installments = await db
      .select()
      .from(payLaterInstallments)
      .where(eq(payLaterInstallments.userId, user.id));

    const formatted = items.map((item) => {
      const itemInstallments = installments.filter((ins) => ins.payLaterId === item.id);
      return {
        ...item,
        installments: itemInstallments,
      };
    });

    return Response.json({ payLaters: formatted });
  } catch (error) {
    console.error("Fetch pay laters error:", error);
    return Response.json({ error: "Failed to fetch Pay Later items" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const { name, totalAmount, interestRate, frequency, dueDate, tag, paymentType, months } = body;
    const trimmedName = name?.trim();

    const parsedTotal = Number.parseInt(String(totalAmount), 10) || 0;
    const parsedRate = Number.parseInt(String(interestRate), 10) || 0;
    const parsedMonths = Math.max(1, Number.parseInt(String(months), 10) || 1);

    if (!trimmedName || parsedTotal <= 0) {
      return Response.json({ error: "Name and valid total amount are required" }, { status: 400 });
    }

    const totalWithInterest = Math.round(parsedTotal * (1 + parsedRate / 100));
    const isOneTime = paymentType === "one_time" || parsedMonths === 1;
    const numMonths = isOneTime ? 1 : parsedMonths;
    const monthlyPayment = Math.round(totalWithInterest / numMonths);

    const payLaterId = generateId();

    await db.insert(payLaters).values({
      id: payLaterId,
      userId: user.id,
      name: trimmedName,
      totalAmount: parsedTotal,
      interestRate: parsedRate,
      frequency: frequency || "Monthly",
      dueDate: dueDate || new Date().toISOString().split("T")[0],
      tag: typeof tag === "string" && tag.trim() ? tag.trim().toLowerCase() : "bills",
      paymentType: isOneTime ? "one_time" : "installment",
      months: numMonths,
      completed: false,
      monthlyPayment,
    });

    const baseDate = new Date(dueDate || Date.now());

    for (let i = 0; i < numMonths; i++) {
      const insDueDate = new Date(baseDate);

      if (frequency === "Weekly") {
        insDueDate.setDate(baseDate.getDate() + i * 7);
      } else if (frequency === "Bi-weekly") {
        insDueDate.setDate(baseDate.getDate() + i * 14);
      } else {
        insDueDate.setMonth(baseDate.getMonth() + i);
      }

      const formattedDueDate = insDueDate.toISOString().split("T")[0];
      const title = isOneTime ? "Full Payment" : `Payment ${i + 1} of ${numMonths}`;

      const currentAmount = i === numMonths - 1
        ? totalWithInterest - monthlyPayment * (numMonths - 1)
        : monthlyPayment;

      await db.insert(payLaterInstallments).values({
        id: generateId(),
        payLaterId,
        userId: user.id,
        title,
        amount: currentAmount,
        dueDate: formattedDueDate,
        isPaid: 0,
      });
    }

    return Response.json({ success: true, id: payLaterId });
  } catch (error) {
    console.error("Create Pay Later error:", error);
    return Response.json({ error: "Failed to create Pay Later item" }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const { installmentId, isPaid, subCategoryId, payLaterId, name, totalAmount, monthlyPayment, dueDate } = body;

    // Handle Pay Later item field updates (name, amounts, dueDate, etc.)
    if (payLaterId && !installmentId) {
      const updatePayload: Record<string, any> = {};
      if (name && typeof name === "string") updatePayload.name = name.trim();
      if (totalAmount !== undefined) updatePayload.totalAmount = Number(totalAmount);
      if (monthlyPayment !== undefined) updatePayload.monthlyPayment = Number(monthlyPayment);
      if (dueDate && typeof dueDate === "string") updatePayload.dueDate = dueDate;
      if (typeof body.tag === "string" && body.tag.trim()) updatePayload.tag = body.tag.trim().toLowerCase();
      if (body.interestRate !== undefined) updatePayload.interestRate = Number(body.interestRate);
      if (body.frequency && typeof body.frequency === "string") updatePayload.frequency = body.frequency;
      if (body.paymentType && typeof body.paymentType === "string") updatePayload.paymentType = body.paymentType;
      if (body.months !== undefined) updatePayload.months = Number(body.months);

      if (Object.keys(updatePayload).length === 0) {
        return Response.json({ error: "No fields to update" }, { status: 400 });
      }

      await db
        .update(payLaters)
        .set(updatePayload)
        .where(and(eq(payLaters.id, payLaterId), eq(payLaters.userId, user.id)));

      // Check existing installments
      const existingInstallments = await db
        .select()
        .from(payLaterInstallments)
        .where(and(eq(payLaterInstallments.payLaterId, payLaterId), eq(payLaterInstallments.userId, user.id)));

      const paidCount = existingInstallments.filter((ins) => ins.isPaid === 1).length;

      // If nothing has been paid yet, regenerate installments to match the updated configuration:
      if (paidCount === 0 && (totalAmount !== undefined || body.months !== undefined || body.frequency !== undefined || dueDate !== undefined)) {
        await db
          .delete(payLaterInstallments)
          .where(and(eq(payLaterInstallments.payLaterId, payLaterId), eq(payLaterInstallments.userId, user.id)));

        const parsedTotal = totalAmount !== undefined ? Number(totalAmount) : 0;
        const parsedRate = body.interestRate !== undefined ? Number(body.interestRate) : 0;
        const totalWithInterest = Math.round(parsedTotal * (1 + parsedRate / 100));
        const parsedMonths = body.months !== undefined ? Math.max(1, Number(body.months)) : 1;
        const isOneTime = body.paymentType === "one_time" || parsedMonths === 1;
        const numMonths = isOneTime ? 1 : parsedMonths;
        const calcMonthly = monthlyPayment !== undefined ? Number(monthlyPayment) : Math.round(totalWithInterest / numMonths);
        const freq = body.frequency || "Monthly";
        const baseDate = new Date(dueDate || Date.now());

        for (let i = 0; i < numMonths; i++) {
          const insDueDate = new Date(baseDate);
          if (freq === "Weekly") {
            insDueDate.setDate(baseDate.getDate() + i * 7);
          } else if (freq === "Bi-weekly") {
            insDueDate.setDate(baseDate.getDate() + i * 14);
          } else {
            insDueDate.setMonth(baseDate.getMonth() + i);
          }
          const formattedDueDate = insDueDate.toISOString().split("T")[0];
          const title = isOneTime ? "Full Payment" : `Payment ${i + 1} of ${numMonths}`;
          const currentAmount = i === numMonths - 1
            ? totalWithInterest - calcMonthly * (numMonths - 1)
            : calcMonthly;

          await db.insert(payLaterInstallments).values({
            id: generateId(),
            payLaterId,
            userId: user.id,
            title,
            amount: currentAmount,
            dueDate: formattedDueDate,
            isPaid: 0,
          });
        }
      }

      return Response.json({ success: true });
    }

    // Handle Installment payment status toggle
    if (installmentId) {
      const paidVal = isPaid ? 1 : 0;
      await db
        .update(payLaterInstallments)
        .set({
          isPaid: paidVal,
          paidAt: paidVal ? new Date() : null,
        })
        .where(and(eq(payLaterInstallments.id, installmentId), eq(payLaterInstallments.userId, user.id)));

      // If marking as paid and a stash was selected, record an expense transaction
      if (paidVal === 1 && subCategoryId) {
        // Get installment amount
        const [ins] = await db
          .select()
          .from(payLaterInstallments)
          .where(and(eq(payLaterInstallments.id, installmentId), eq(payLaterInstallments.userId, user.id)));

        if (ins) {
          // Get parent payLater
          const [parentPayLater] = await db
            .select()
            .from(payLaters)
            .where(and(eq(payLaters.id, ins.payLaterId), eq(payLaters.userId, user.id)));

          // Get all installments for this payLater to determine installment index and total count
          const allIns = await db
            .select()
            .from(payLaterInstallments)
            .where(and(eq(payLaterInstallments.payLaterId, ins.payLaterId), eq(payLaterInstallments.userId, user.id)))
            .orderBy(payLaterInstallments.dueDate);

          const insIndex = allIns.findIndex((item) => item.id === ins.id);
          const currentNum = insIndex !== -1 ? insIndex + 1 : 1;
          const totalNum = allIns.length > 0 ? allIns.length : (parentPayLater?.months || 1);

          const payLaterName = parentPayLater?.name || "PayLater";
          const formattedNote = `PayLater: ${payLaterName} [${currentNum}/${totalNum}]`;

          // Deduct from subcategory
          const { subcategories, transactions } = await import("@/db/schema");
          const { sql } = await import("drizzle-orm");
          const { generateId: genId } = await import("@/app/lib/auth");

          await db
            .update(subcategories)
            .set({ digital: sql`${subcategories.digital} - ${ins.amount}` })
            .where(and(eq(subcategories.id, subCategoryId), eq(subcategories.userId, user.id)));

          await db.insert(transactions).values({
            id: genId(),
            userId: user.id,
            subCategoryId,
            type: "expense",
            amount: ins.amount,
            source: "digital",
            description: formattedNote,
            details: JSON.stringify({ note: formattedNote, tag: parentPayLater?.tag || "bills" }),
          });
        }
      }

      return Response.json({ success: true });
    }

    return Response.json({ error: "Invalid payload" }, { status: 400 });
  } catch (error) {
    console.error("Update pay-later error:", error);
    return Response.json({ error: "Failed to update item" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return Response.json({ error: "Pay Later ID required" }, { status: 400 });
    }

    await db
      .delete(payLaterInstallments)
      .where(and(eq(payLaterInstallments.payLaterId, id), eq(payLaterInstallments.userId, user.id)));

    await db
      .delete(payLaters)
      .where(and(eq(payLaters.id, id), eq(payLaters.userId, user.id)));

    return Response.json({ success: true });
  } catch (error) {
    console.error("Delete Pay Later error:", error);
    return Response.json({ error: "Failed to delete Pay Later item" }, { status: 500 });
  }
}

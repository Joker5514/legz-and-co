import { adminProcedure, router } from "../_core/trpc";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, isNull, like, or, sql, inArray, count } from "drizzle-orm";
import { getAuditLogs, getAuditLogActions, getDb } from "../db";
import { todayStats, listTickets } from "../opsStore";
import { resolvePaymentMode, toCents } from "../pricing";
import { auditLogs,
  orders, orderItems, products, productVariants, customers, users, addresses, refunds, productionJobs, heldWebhookEvents,
  ownerNotifications, systemSettings, supportTickets, inboxMessages,
} from "../../drizzle/schema";
import { normalizeLayout, lowStockAlerts, supplierSaleAlerts, invoiceTotals, isSafeSupplierUrl, ADMIN_WIDGETS } from "../adminHub";
import { ORDER_STATUSES, canTransitionOrderStatus, refundableRemainder } from "../orderState";
import { isPaymentsPaused, runCancellationLinkCleanup, SQUARE_DEAD_LETTER_STATUS } from "../payments";

async function requireDb() {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
  return db;
}

/**
 * Owner admin API (H6). Every screen under /admin reads from here, never
 * from hard-coded sample data.
 */
export const adminRouter = router({
  auditLogs: adminProcedure
    .input(z.object({
      limit: z.number().min(1).max(100).default(50),
      offset: z.number().min(0).default(0),
      action: z.string().trim().max(255).optional(),
      search: z.string().trim().max(100).optional(),
    }))
    .query(async ({ input }) => getAuditLogs(input.limit, input.offset, { action: input.action || undefined, search: input.search || undefined })),

  auditLogActions: adminProcedure.query(async () => getAuditLogActions()),

  getDashboardStats: adminProcedure.query(async () => {
    const stats = await todayStats();
    const tickets = await listTickets(100);
    const paused = await isPaymentsPaused();
    return {
      ordersToday: stats.ordersToday,
      revenueToday: stats.revenueToday,
      paymentMode: resolvePaymentMode(process.env, paused),
      openTickets: tickets.filter((t) => t.status === "open" || t.status === "in_progress").length,
      demoData: stats.demo,
      lastUpdated: new Date(),
    };
  }),

  /** Real business summary for the admin dashboard. */
  summary: adminProcedure.query(async () => {
    const db = await requireDb();
    const [orderAgg] = await db.select({
      total: count(),
      paidCents: sql<string>`coalesce(sum(case when ${orders.paymentStatus} in ('paid','partially_refunded','refunded') then round(${orders.total} * 100) - ${orders.refundedCents} else 0 end), 0)`,
      awaitingFulfilment: sql<string>`coalesce(sum(case when ${orders.status} in ('confirmed','processing') then 1 else 0 end), 0)`,
      unpaid: sql<string>`coalesce(sum(case when ${orders.paymentStatus} in ('unpaid','awaiting_payment') and ${orders.status} = 'pending' then 1 else 0 end), 0)`,
    }).from(orders);
    const [custAgg] = await db.select({ n: count() }).from(customers);
    const [heldAgg] = await db.select({ n: count() }).from(heldWebhookEvents)
      .where(inArray(heldWebhookEvents.status, ["held", "failed", SQUARE_DEAD_LETTER_STATUS]));
    const [pendingRefunds] = await db.select({ n: count() }).from(refunds).where(eq(refunds.status, "pending"));
    const recent = await db.select({ id: orders.id, orderNumber: orders.orderNumber, status: orders.status, paymentStatus: orders.paymentStatus,
      total: orders.total, createdAt: orders.createdAt }).from(orders).orderBy(desc(orders.createdAt)).limit(5);
    return {
      totalOrders: Number(orderAgg?.total ?? 0),
      netPaidCents: Number(orderAgg?.paidCents ?? 0),
      awaitingFulfilment: Number(orderAgg?.awaitingFulfilment ?? 0),
      unpaidOpen: Number(orderAgg?.unpaid ?? 0),
      customers: Number(custAgg?.n ?? 0),
      heldPaymentEvents: Number(heldAgg?.n ?? 0),
      pendingRefunds: Number(pendingRefunds?.n ?? 0),
      paymentsPaused: await isPaymentsPaused(),
      recent,
    };
  }),

  orders: router({
    list: adminProcedure
      .input(z.object({
        status: z.enum(ORDER_STATUSES).optional(),
        paymentStatus: z.string().max(30).optional(),
        search: z.string().trim().max(100).optional(),
        limit: z.number().int().min(1).max(100).default(50),
        offset: z.number().int().min(0).default(0),
      }).default({ limit: 50, offset: 0 }))
      .query(async ({ input }) => {
        const db = await requireDb();
        const conds = [];
        if (input.status) conds.push(eq(orders.status, input.status));
        if (input.paymentStatus) conds.push(eq(orders.paymentStatus, input.paymentStatus));
        if (input.search) {
          const q = "%" + input.search.replace(/[%_\\]/g, "") + "%";
          // Only a search that is entirely digits (optionally "#123") is treated as an order id.
          const idMatch = /^#?(\d+)$/.exec(input.search);
          const asId = idMatch ? Number(idMatch[1]) : NaN;
          conds.push(or(like(orders.orderNumber, q), like(orders.contactEmail, q), like(users.email, q), like(users.name, q),
            ...(Number.isInteger(asId) && asId > 0 ? [eq(orders.id, asId)] : []))!);
        }
        const where = conds.length ? and(...conds) : undefined;
        const rows = await db.select({
          id: orders.id, orderNumber: orders.orderNumber, status: orders.status, paymentStatus: orders.paymentStatus,
          paymentProvider: orders.paymentProvider, total: orders.total, refundedCents: orders.refundedCents,
          contactEmail: orders.contactEmail, contactPhone: orders.contactPhone,
          fulfillmentMethod: orders.fulfillmentMethod,
          createdAt: orders.createdAt, customerName: users.name, customerEmail: users.email,
          shippingAddressId: orders.shippingAddressId,
        }).from(orders)
          .leftJoin(customers, eq(orders.customerId, customers.id))
          .leftJoin(users, eq(customers.userId, users.id))
          .where(where).orderBy(desc(orders.createdAt), desc(orders.id)).limit(input.limit).offset(input.offset);
        const [agg] = await db.select({ n: count() }).from(orders)
          .leftJoin(customers, eq(orders.customerId, customers.id))
          .leftJoin(users, eq(customers.userId, users.id)).where(where);
        const byStatus = await db.select({ status: orders.status, n: count() }).from(orders).groupBy(orders.status);
        return { rows, total: Number(agg?.n ?? 0), byStatus: Object.fromEntries(byStatus.map((b) => [b.status ?? "pending", Number(b.n)])) };
      }),

    get: adminProcedure.input(z.object({ id: z.number().int().positive() })).query(async ({ input }) => {
      const db = await requireDb();
      const [order] = await db.select().from(orders).where(eq(orders.id, input.id)).limit(1);
      if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found" });
      const items = await db.select({
        id: orderItems.id, productId: orderItems.productId, productName: products.name, variantName: productVariants.name,
        quantity: orderItems.quantity, pricePerUnit: orderItems.pricePerUnit, totalPrice: orderItems.totalPrice,
        customizationData: orderItems.customizationData,
        variantSnapshot: orderItems.variantSnapshot,
        personalization: orderItems.personalization,
      }).from(orderItems)
        .leftJoin(products, eq(orderItems.productId, products.id))
        .leftJoin(productVariants, eq(orderItems.variantId, productVariants.id))
        .where(eq(orderItems.orderId, order.id));
      const [address] = order.shippingAddressId
        ? await db.select().from(addresses).where(eq(addresses.id, order.shippingAddressId)).limit(1) : [];
      const [customer] = await db.select({ name: users.name, email: users.email, phone: customers.phone }).from(customers)
        .leftJoin(users, eq(customers.userId, users.id)).where(eq(customers.id, order.customerId ?? -1)).limit(1);
      const refundRows = await db.select().from(refunds).where(eq(refunds.orderId, order.id)).orderBy(desc(refunds.createdAt));
      const [job] = await db.select().from(productionJobs).where(eq(productionJobs.orderId, order.id)).limit(1);
      return {
        order, items, shippingAddress: address ?? null, customer: customer ?? null, refunds: refundRows,
        productionJob: job ?? null,
        refundableCents: ["paid", "partially_refunded"].includes(order.paymentStatus ?? "")
          ? refundableRemainder(toCents(order.total), refundRows) : 0,
      };
    }),

    /** Forward-only fulfilment status changes (C2 state machine). */
    updateStatus: adminProcedure
      .input(z.object({ id: z.number().int().positive(), status: z.enum(ORDER_STATUSES) }))
      .mutation(async ({ input, ctx }) => {
        const db = await requireDb();
        const [order] = await db.select().from(orders).where(eq(orders.id, input.id)).limit(1);
        if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found" });
        const check = canTransitionOrderStatus(order, input.status);
        if (!check.ok) throw new TRPCError({ code: "BAD_REQUEST", message: check.reason ?? "Transition not allowed" });
        // Optimistic: only applies if nobody changed the status meanwhile. The
        // audit row is written in the same transaction, so a status change can
        // never persist without its audit record.
        await db.transaction(async (tx) => {
          const res: any = await tx.update(orders).set({ status: input.status, updatedAt: new Date() })
            .where(and(eq(orders.id, order.id), order.status == null ? isNull(orders.status) : eq(orders.status, order.status)));
          if (Number(res?.[0]?.affectedRows ?? 0) === 0) throw new TRPCError({ code: "CONFLICT", message: "Order changed; reload and try again" });
          await tx.insert(auditLogs).values({ userId: ctx.user.id, action: "UPDATE_ORDER_STATUS", entityType: "order", entityId: order.id,
            changes: { from: order.status, to: input.status } });
        });
        // A cancelled order's Square checkout URL must not stay reusable.
        // Deactivation runs after the status commit; a failure is logged,
        // receipted and owner-notified inside the service and never rolls
        // the cancellation back.
        let paymentLinkDeactivation: string | undefined;
        if (input.status === "cancelled") {
          // Re-read: a checkout that landed concurrently may have stored a
          // newer link than the pre-transaction snapshot. The re-read is
          // best-effort: if it fails after the commit, cleanup still runs
          // against the snapshot so deactivation/owner notification happen.
          paymentLinkDeactivation = await runCancellationLinkCleanup({
            db,
            order,
            readFresh: async () => {
              const [fresh] = await db.select().from(orders).where(eq(orders.id, order.id)).limit(1);
              return fresh;
            },
          });
        }
        return { id: order.id, status: input.status, paymentLinkDeactivation };
      }),
  }),

  customers: adminProcedure
    .input(z.object({ search: z.string().trim().max(100).optional(), limit: z.number().int().min(1).max(100).default(50), offset: z.number().int().min(0).default(0) })
      .default({ limit: 50, offset: 0 }))
    .query(async ({ input }) => {
      const db = await requireDb();
      const q = input.search ? "%" + input.search.replace(/[%_\\]/g, "") + "%" : null;
      const where = q ? or(like(users.name, q), like(users.email, q)) : undefined;
      const rows = await db.select({ id: customers.id, name: users.name, email: users.email, phone: customers.phone,
        createdAt: customers.createdAt, lastSignedIn: users.lastSignedIn })
        .from(customers).leftJoin(users, eq(customers.userId, users.id)).where(where)
        .orderBy(desc(customers.createdAt), desc(customers.id)).limit(input.limit).offset(input.offset);
      const ids = rows.map((r) => r.id);
      const stats = ids.length ? await db.select({ customerId: orders.customerId, n: count(),
        spentCents: sql<string>`coalesce(sum(case when ${orders.paymentStatus} in ('paid','partially_refunded') then round(${orders.total} * 100) - ${orders.refundedCents} else 0 end), 0)` })
        .from(orders).where(inArray(orders.customerId, ids)).groupBy(orders.customerId) : [];
      const byId = new Map(stats.map((s) => [s.customerId, s]));
      return rows.map((r) => ({ ...r, orderCount: Number(byId.get(r.id)?.n ?? 0), netSpentCents: Number(byId.get(r.id)?.spentCents ?? 0) }));
    }),

  /** Admin hub: inventory/suppliers/invoices/notifications/customers/layout. Owner+dev (adminProcedure). */
  hub: router({
    inventory: adminProcedure.input(z.object({ search: z.string().trim().max(100).optional() }).default({})).query(async ({input}) => {
      const db = await requireDb();
      const rows = await db.select().from(products).orderBy(desc(products.updatedAt)).limit(500);
      const vars = await db.select().from(productVariants).where(eq(productVariants.status,"active"));
      const q = input.search?.toLowerCase();
      return rows.filter(r=>!q||r.name.toLowerCase().includes(q)||(r.supplierName??"").toLowerCase().includes(q))
        .map(r=>({...r, variants: vars.filter(v=>v.productId===r.id),
          totalStock: vars.filter(v=>v.productId===r.id).reduce((a,v)=>a+(v.stock??0),0),
          lowStock: !!r.trackStock && vars.some(v=>v.productId===r.id && (v.stock??0)<=(r.lowStockThreshold??5))}));
    }),
    bulkUpdate: adminProcedure.input(z.object({ items: z.array(z.object({
      id: z.number().int().positive(),
      basePrice: z.number().min(0).max(100000).optional(),
      status: z.enum(["active","inactive","archived"]).optional(),
      trackStock: z.boolean().optional(), lowStockThreshold: z.number().int().min(0).max(10000).optional(),
      reorderQuantity: z.number().int().min(0).max(100000).optional(),
      supplierName: z.string().trim().max(255).nullable().optional(),
      supplierUrl: z.string().trim().max(1000).nullable().optional(),
      supplierSku: z.string().trim().max(100).nullable().optional(),
      supplierCost: z.number().min(0).max(100000).nullable().optional(),
      supplierSalePrice: z.number().min(0).max(100000).nullable().optional(),
      supplierSaleEndsAt: z.string().nullable().optional(),
      variantStock: z.array(z.object({id:z.number().int().positive(), stock:z.number().int().min(0).max(1000000)})).max(100).optional(),
    })).min(1).max(200) })).mutation(async ({input,ctx}) => {
      const db = await requireDb();
      for (const it of input.items) if (it.supplierUrl && !isSafeSupplierUrl(it.supplierUrl))
        throw new TRPCError({code:"BAD_REQUEST",message:"Supplier link must start with https://"});
      await db.transaction(async (tx) => {
        for (const it of input.items) {
          const {id, variantStock, basePrice, supplierCost, supplierSalePrice, supplierSaleEndsAt, ...rest} = it as any;
          const set:any = {...rest, updatedAt:new Date()};
          if (basePrice!==undefined) set.basePrice=basePrice.toFixed(2);
          if (supplierCost!==undefined) set.supplierCost=supplierCost?.toFixed(2)??null;
          if (supplierSalePrice!==undefined) set.supplierSalePrice=supplierSalePrice?.toFixed(2)??null;
          if (supplierSaleEndsAt!==undefined) set.supplierSaleEndsAt=supplierSaleEndsAt?new Date(supplierSaleEndsAt):null;
          await tx.update(products).set(set).where(eq(products.id,id));
          for (const v of variantStock??[]) await tx.update(productVariants).set({stock:v.stock,updatedAt:new Date()})
            .where(and(eq(productVariants.id,v.id),eq(productVariants.productId,id)));
        }
        await tx.insert(auditLogs).values({userId:ctx.user.id,action:"ADMIN_HUB_BULK_INVENTORY",entityType:"product",
          changes:{ids:input.items.map(i=>i.id)}});
      });
      return {updated:input.items.length};
    }),
    invoices: adminProcedure.input(z.object({search:z.string().trim().max(100).optional(),limit:z.number().int().min(1).max(100).default(50)}).default({limit:50}))
      .query(async ({input}) => {
        const db=await requireDb();
        const rows=await db.select({id:orders.id,orderNumber:orders.orderNumber,status:orders.status,paymentStatus:orders.paymentStatus,
          total:orders.total,refundedCents:orders.refundedCents,createdAt:orders.createdAt,paidAt:orders.paidAt,channel:orders.channel,
          customerName:users.name,customerEmail:users.email,contactEmail:orders.contactEmail,walkInName:orders.walkInName})
          .from(orders).leftJoin(customers,eq(orders.customerId,customers.id)).leftJoin(users,eq(customers.userId,users.id))
          .orderBy(desc(orders.createdAt)).limit(input.limit);
        const q=input.search?.toLowerCase();
        return rows.filter(r=>!q||JSON.stringify(r).toLowerCase().includes(q))
          .map(r=>({...r,invoiceNumber:`INV-${r.orderNumber}`,balanceCents:Math.max(0,Math.round(Number(r.total)*100)-(r.refundedCents??0))}));
      }),
    invoice: adminProcedure.input(z.object({id:z.number().int().positive()})).query(async ({input}) => {
      const db=await requireDb();
      const [order]=await db.select().from(orders).where(eq(orders.id,input.id)).limit(1);
      if(!order) throw new TRPCError({code:"NOT_FOUND",message:"Invoice not found"});
      const items=await db.select({id:orderItems.id,productName:products.name,customName:orderItems.customName,
        variantName:productVariants.name,quantity:orderItems.quantity,pricePerUnit:orderItems.pricePerUnit,totalPrice:orderItems.totalPrice})
        .from(orderItems).leftJoin(products,eq(orderItems.productId,products.id))
        .leftJoin(productVariants,eq(orderItems.variantId,productVariants.id)).where(eq(orderItems.orderId,order.id));
      const [customer]=await db.select({name:users.name,email:users.email,phone:customers.phone}).from(customers)
        .leftJoin(users,eq(customers.userId,users.id)).where(eq(customers.id,order.customerId??-1)).limit(1);
      return {invoiceNumber:`INV-${order.orderNumber}`,order,items,customer:customer??null,totals:invoiceTotals(order)};
    }),
    notifications: adminProcedure.query(async () => {
      const db=await requireDb();
      const rows=await db.select().from(ownerNotifications).orderBy(desc(ownerNotifications.createdAt)).limit(100);
      return {rows, unread:rows.filter(r=>!r.isRead).length};
    }),
    syncAlerts: adminProcedure.mutation(async ({ctx}) => {
      const db=await requireDb();
      const prods=await db.select().from(products).limit(500);
      const vars=await db.select().from(productVariants).where(eq(productVariants.status,"active"));
      const byId=new Map(prods.map(p=>[p.id,p]));
      const alerts=[...lowStockAlerts(vars.map(v=>{const p=byId.get(v.productId);return{productId:v.productId,productName:p?.name??"Product",
        variantId:v.id,variantName:v.name,stock:v.stock,trackStock:p?.trackStock??false,threshold:p?.lowStockThreshold??5,
        supplierName:p?.supplierName,supplierUrl:p?.supplierUrl}})),
        ...supplierSaleAlerts(prods)];
      let created=0;
      for(const a of alerts){
        const [exists]=await db.select({id:ownerNotifications.id}).from(ownerNotifications)
          .where(eq(ownerNotifications.dedupeKey,a.dedupeKey)).limit(1);
        if(!exists){await db.insert(ownerNotifications).values({type:a.type,title:a.title,body:a.body,
          relatedType:a.relatedType,relatedId:a.relatedId,dedupeKey:a.dedupeKey});created++;}
      }
      const [openTickets]=await db.select({n:count()}).from(supportTickets).where(inArray(supportTickets.status,["open","in_progress"]));
      const [newMsgs]=await db.select({n:count()}).from(inboxMessages).where(eq(inboxMessages.status,"new"));
      await db.insert(auditLogs).values({userId:ctx.user.id,action:"ADMIN_HUB_SYNC_ALERTS",entityType:"notification",changes:{created}});
      return {created, activeAlerts:alerts.length, openTickets:Number(openTickets?.n??0), newMessages:Number(newMsgs?.n??0)};
    }),
    markNotificationRead: adminProcedure.input(z.object({id:z.number().int().positive().optional(),all:z.boolean().optional()}))
      .mutation(async ({input})=>{const db=await requireDb();
        if(input.all) await db.update(ownerNotifications).set({isRead:true});
        else if(input.id) await db.update(ownerNotifications).set({isRead:true}).where(eq(ownerNotifications.id,input.id));
        return {ok:true};}),
    customer360: adminProcedure.input(z.object({id:z.number().int().positive()})).query(async ({input})=>{
      const db=await requireDb();
      const [c]=await db.select({id:customers.id,name:users.name,email:users.email,phone:customers.phone,
        adminNotes:customers.adminNotes,marketingOptIn:customers.marketingOptIn,createdAt:customers.createdAt,lastSignedIn:users.lastSignedIn})
        .from(customers).leftJoin(users,eq(customers.userId,users.id)).where(eq(customers.id,input.id)).limit(1);
      if(!c) throw new TRPCError({code:"NOT_FOUND",message:"Customer not found"});
      const ords=await db.select().from(orders).where(eq(orders.customerId,input.id)).orderBy(desc(orders.createdAt)).limit(50);
      const addrs=await db.select().from(addresses).where(eq(addresses.customerId,input.id));
      const tickets=await db.select().from(supportTickets).where(eq(supportTickets.customerId,input.id)).orderBy(desc(supportTickets.createdAt)).limit(20);
      const lifetimeCents=ords.filter(o=>["paid","partially_refunded"].includes(o.paymentStatus??""))
        .reduce((a,o)=>a+Math.round(Number(o.total)*100)-(o.refundedCents??0),0);
      return {customer:c,orders:ords,addresses:addrs,tickets,lifetimeCents,orderCount:ords.length};
    }),
    saveCustomerNotes: adminProcedure.input(z.object({id:z.number().int().positive(),adminNotes:z.string().max(5000)}))
      .mutation(async ({input,ctx})=>{const db=await requireDb();
        await db.transaction(async(tx)=>{
          await tx.update(customers).set({adminNotes:input.adminNotes||null,updatedAt:new Date()}).where(eq(customers.id,input.id));
          await tx.insert(auditLogs).values({userId:ctx.user.id,action:"ADMIN_HUB_CUSTOMER_NOTES",entityType:"customer",entityId:input.id,changes:{length:input.adminNotes.length}});
        }); return {ok:true};}),
    layout: adminProcedure.query(async ({ctx})=>{
      const db=await requireDb(); const key=`admin_layout_${ctx.user.id}`;
      const [row]=await db.select().from(systemSettings).where(eq(systemSettings.key,key)).limit(1);
      let parsed:unknown=null; try{parsed=row?.value?JSON.parse(row.value):null}catch{}
      return normalizeLayout(parsed);
    }),
    saveLayout: adminProcedure.input(z.object({widgets:z.array(z.object({id:z.enum(ADMIN_WIDGETS),visible:z.boolean()})).max(20)}))
      .mutation(async ({input,ctx})=>{const db=await requireDb(); const key=`admin_layout_${ctx.user.id}`;
        const value=JSON.stringify(normalizeLayout(input.widgets));
        const [row]=await db.select({id:systemSettings.id}).from(systemSettings).where(eq(systemSettings.key,key)).limit(1);
        if(row) await db.update(systemSettings).set({value,updatedAt:new Date()}).where(eq(systemSettings.id,row.id));
        else await db.insert(systemSettings).values({key,value,type:"json"});
        await db.insert(auditLogs).values({userId:ctx.user.id,action:"ADMIN_HUB_LAYOUT",entityType:"user",entityId:ctx.user.id,changes:{widgets:input.widgets}});
        return normalizeLayout(input.widgets);}),
  }),
});

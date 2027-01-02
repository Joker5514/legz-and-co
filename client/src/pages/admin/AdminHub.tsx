import { useEffect, useState } from "react";
import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import { Card } from "@/components/ui/card";
import { formatCents, formatMoney } from "@/components/admin/StatusLabel";

const LABELS: Record<string,string> = {alerts:"Alerts",sales:"Sales",orders:"Orders",invoices:"Invoices",inventory:"Inventory",suppliers:"Suppliers",customers:"Customers",messages:"Messages"};
export default function AdminHub(){
  const utils = trpc.useUtils();
  const layout = trpc.admin.hub.layout.useQuery();
  const summary = trpc.admin.summary.useQuery();
  const inventory = trpc.admin.hub.inventory.useQuery({});
  const invoices = trpc.admin.hub.invoices.useQuery({limit:50});
  const orders = trpc.admin.orders.list.useQuery({limit:20,offset:0});
  const notifs = trpc.admin.hub.notifications.useQuery();
  const customers = trpc.admin.customers.useQuery({limit:50,offset:0});
  const [tab,setTab]=useState("home"); const [customize,setCustomize]=useState(false);
  const [selected,setSelected]=useState<Set<number>>(new Set()); const [bulkPrice,setBulkPrice]=useState("");
  const [invoiceId,setInvoiceId]=useState<number|null>(null); const [customerId,setCustomerId]=useState<number|null>(null);
  const [notes,setNotes]=useState(""); const [msg,setMsg]=useState("");
  const invoice = trpc.admin.hub.invoice.useQuery({id:invoiceId??0},{enabled:!!invoiceId});
  const c360 = trpc.admin.hub.customer360.useQuery({id:customerId??0},{enabled:!!customerId});
  useEffect(()=>{ if(c360.data) setNotes(c360.data.customer.adminNotes??""); },[c360.data?.customer.id]);
  const bulk = trpc.admin.hub.bulkUpdate.useMutation({onSuccess:()=>{setMsg("Saved.");utils.admin.hub.inventory.invalidate();}});
  const saveLayout = trpc.admin.hub.saveLayout.useMutation({onSuccess:()=>utils.admin.hub.layout.invalidate()});
  const sync = trpc.admin.hub.syncAlerts.useMutation({onSuccess:(r)=>{setMsg(`Alerts checked: ${r.created} new, ${r.activeAlerts} active.`);utils.admin.hub.notifications.invalidate();}});
  const markRead = trpc.admin.hub.markNotificationRead.useMutation({onSuccess:()=>utils.admin.hub.notifications.invalidate()});
  const saveNotes = trpc.admin.hub.saveCustomerNotes.useMutation({onSuccess:()=>setMsg("Customer notes saved.")});
  const widgets = layout.data ?? [];
  const move=(i:number,d:number)=>{const w=[...widgets];const j=i+d;if(j<0||j>=w.length)return;[w[i],w[j]]=[w[j],w[i]];saveLayout.mutate({widgets:w as any});};
  const toggle=(i:number)=>{const w=widgets.map((x,k)=>k===i?{...x,visible:!x.visible}:x);saveLayout.mutate({widgets:w as any});};
  const widgetBody=(id:string)=>{
    if(id==="alerts") return <><p className="text-3xl font-bold">{notifs.data?.unread??0} unread</p><button className="underline" onClick={()=>setTab("notifications")}>Open notifications</button></>;
    if(id==="sales") return <p className="text-3xl font-bold">{formatCents(summary.data?.netPaidCents??0)}</p>;
    if(id==="orders") return <><p className="text-3xl font-bold">{summary.data?.totalOrders??0}</p><button className="underline" onClick={()=>setTab("orders")}>See orders</button></>;
    if(id==="invoices") return <><p className="text-3xl font-bold">{invoices.data?.length??0}</p><button className="underline" onClick={()=>setTab("invoices")}>See invoices</button></>;
    if(id==="inventory") return <><p className="text-3xl font-bold">{inventory.data?.length??0} products</p><p>{inventory.data?.filter(p=>p.lowStock).length??0} low stock</p><button className="underline" onClick={()=>setTab("inventory")}>Edit inventory</button></>;
    if(id==="suppliers") return <><p>{inventory.data?.filter(p=>p.supplierUrl).length??0} linked to a supplier</p><button className="underline" onClick={()=>setTab("inventory")}>Supplier links</button></>;
    if(id==="customers") return <><p className="text-3xl font-bold">{summary.data?.customers??0}</p><button className="underline" onClick={()=>setTab("customers")}>See customers</button></>;
    return <Link href="/admin/command-center" className="underline">Inbox & messages</Link>;
  };
  return <div className="space-y-6 p-4 max-w-6xl mx-auto">
    <div className="flex flex-wrap gap-3 items-center justify-between">
      <h1 className="text-3xl font-bold">Store admin</h1>
      <div className="flex gap-2 flex-wrap">
        <button className="legz-btn legz-btn--secondary" onClick={()=>sync.mutate()}>Check stock & supplier sales</button>
        <button className="legz-btn legz-btn--secondary" onClick={()=>setCustomize(!customize)}>{customize?"Done customizing":"Customize page"}</button>
        <Link href="/owner/sell" className="legz-btn legz-btn--primary">Sell / tap to pay</Link>
      </div>
    </div>
    {msg&&<p role="status" className="p-3 bg-muted rounded">{msg}</p>}
    <nav className="flex gap-2 flex-wrap" aria-label="Admin sections">
      {["home","inventory","invoices","orders","notifications","customers"].map(t=>
        <button key={t} onClick={()=>setTab(t)} className={`px-4 py-2 rounded-full border ${tab===t?"bg-primary text-primary-foreground":""}`}>
          {t[0].toUpperCase()+t.slice(1)}{t==="notifications"&&notifs.data?.unread?` (${notifs.data.unread})`:""}</button>)}
    </nav>

    {tab==="home"&&<section className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {widgets.filter(w=>customize||w.visible).map((w,i)=><Card key={w.id} className="p-5">
        <h2 className="font-bold mb-2">{LABELS[w.id]}</h2>{widgetBody(w.id)}
        {customize&&<div className="flex gap-2 mt-3 text-sm">
          <button className="underline" onClick={()=>toggle(widgets.indexOf(w))}>{w.visible?"Hide":"Show"}</button>
          <button className="underline" onClick={()=>move(widgets.indexOf(w),-1)}>Move up</button>
          <button className="underline" onClick={()=>move(widgets.indexOf(w),1)}>Move down</button></div>}
      </Card>)}
    </section>}

    {tab==="inventory"&&<section className="space-y-4">
      <div className="flex flex-wrap gap-2 items-center">
        <input aria-label="Bulk price" placeholder="Bulk price $" value={bulkPrice} onChange={e=>setBulkPrice(e.target.value)} className="border rounded px-3 py-2"/>
        <button className="legz-btn legz-btn--secondary" disabled={!selected.size||!bulkPrice}
          onClick={()=>bulk.mutate({items:Array.from(selected).map(id=>({id,basePrice:Number(bulkPrice)}))})}>Set price on {selected.size} selected</button>
        <button className="legz-btn legz-btn--secondary" disabled={!selected.size}
          onClick={()=>bulk.mutate({items:Array.from(selected).map(id=>({id,status:"active" as const}))})}>Show selected</button>
        <button className="legz-btn legz-btn--secondary" disabled={!selected.size}
          onClick={()=>bulk.mutate({items:Array.from(selected).map(id=>({id,status:"inactive" as const}))})}>Hide selected</button>
        <Link href="/owner/products" className="underline">Add / import products</Link>
      </div>
      <p className="text-sm text-muted-foreground">Supplier sale alerts use the sale price you enter here (manual price-watch — we never scrape supplier sites). Turn on “track stock” to get low-stock alerts.</p>
      {(inventory.data??[]).map(p=><InventoryRow key={p.id} p={p} selected={selected.has(p.id)}
        onSelect={(on:boolean)=>setSelected(s=>{const n=new Set(s);on?n.add(p.id):n.delete(p.id);return n;})}
        onSave={(item:any)=>bulk.mutate({items:[item]})} />)}
      {inventory.isLoading&&<p>Loading inventory…</p>}
    </section>}

    {tab==="invoices"&&<section className="space-y-3">
      {(invoices.data??[]).map(inv=><Card key={inv.id} className="p-4 flex flex-wrap justify-between gap-2">
        <div><b>{inv.invoiceNumber}</b> · {inv.customerName??inv.walkInName??inv.contactEmail??"Walk-in"} · {inv.paymentStatus} · {new Date(inv.createdAt).toLocaleDateString()}</div>
        <div>{formatMoney(inv.total)} {inv.balanceCents>0&&<span>({formatCents(inv.balanceCents)} balance)</span>}
        <button className="underline ml-3" onClick={()=>setInvoiceId(inv.id)}>View / print</button></div></Card>)}
      {invoice.data&&<Card className="p-6 print:shadow-none" id="invoice-print">
        <h2 className="text-2xl font-bold">Legz & Co. — {invoice.data.invoiceNumber}</h2>
        <p>{invoice.data.customer?.name??invoice.data.order.walkInName??""} {invoice.data.customer?.email??invoice.data.order.contactEmail??""}</p>
        <table className="w-full mt-4"><tbody>{invoice.data.items.map(i=><tr key={i.id}>
          <td>{i.productName??i.customName} {i.variantName??""}</td><td>×{i.quantity}</td><td>{formatMoney(i.pricePerUnit)}</td><td>{formatMoney(i.totalPrice)}</td></tr>)}</tbody></table>
        <p className="mt-4">Subtotal {formatCents(invoice.data.totals.subtotalCents)} · Delivery {formatCents(invoice.data.totals.shippingCents)} · Tax {formatCents(invoice.data.totals.taxCents)} · <b>Total {formatCents(invoice.data.totals.totalCents)}</b></p>
        <button className="legz-btn legz-btn--primary mt-4 print:hidden" onClick={()=>window.print()}>Print / save PDF</button>
      </Card>}
    </section>}

    {tab==="orders"&&<section className="space-y-3">
      {(orders.data?.rows??[]).map(o=><Card key={o.id} className="p-4 flex justify-between flex-wrap gap-2">
        <span><b>#{o.id}</b> {o.orderNumber} · {o.customerName??o.contactEmail??""} · {o.status} · {o.paymentStatus}</span>
        <span>{formatMoney(o.total)} <Link className="underline ml-2" href="/admin/orders">Manage</Link></span></Card>)}
    </section>}

    {tab==="notifications"&&<section className="space-y-3">
      <button className="underline" onClick={()=>markRead.mutate({all:true})}>Mark all read</button>
      {(notifs.data?.rows??[]).map(n=><Card key={n.id} className={`p-4 ${n.isRead?"opacity-60":""}`}>
        <b>{n.title}</b><p className="text-sm">{n.body}</p>
        <p className="text-xs text-muted-foreground">{n.type} · {new Date(n.createdAt).toLocaleString()}</p>
        {!n.isRead&&<button className="underline text-sm" onClick={()=>markRead.mutate({id:n.id})}>Mark read</button>}
      </Card>)}
      {!notifs.data?.rows.length&&<p>No notifications yet. Tap “Check stock & supplier sales”.</p>}
    </section>}

    {tab==="customers"&&<section className="space-y-3">
      {(customers.data??[]).map(c=><Card key={c.id} className="p-4 flex justify-between flex-wrap gap-2">
        <span><b>{c.name??c.email}</b> · {c.email} · {c.phone??""}</span>
        <span>{c.orderCount} orders · {formatCents(c.netSpentCents)} lifetime
        <button className="underline ml-3" onClick={()=>setCustomerId(c.id)}>Open</button></span></Card>)}
      {c360.data&&<Card className="p-6 space-y-3">
        <h2 className="text-xl font-bold">{c360.data.customer.name??c360.data.customer.email}</h2>
        <p>{c360.data.customer.email} · {c360.data.customer.phone??"no phone"} · {c360.data.orderCount} orders · {formatCents(c360.data.lifetimeCents)} lifetime</p>
        <ul>{c360.data.orders.map(o=><li key={o.id}>Order {o.orderNumber} — {o.status}/{o.paymentStatus} — {formatMoney(o.total)}</li>)}</ul>
        <p>{c360.data.tickets.length} support ticket(s)</p>
        <label className="block">Private notes<textarea className="border rounded w-full p-2" rows={3} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
        <button className="legz-btn legz-btn--primary" onClick={()=>saveNotes.mutate({id:c360.data.customer.id,adminNotes:notes})}>Save notes</button>
      </Card>}
    </section>}
  </div>;
}
function InventoryRow({p,selected,onSelect,onSave}:any){
  const [f,setF]=useState<any>({basePrice:p.basePrice,supplierName:p.supplierName??"",supplierUrl:p.supplierUrl??"",
    supplierSku:p.supplierSku??"",supplierCost:p.supplierCost??"",supplierSalePrice:p.supplierSalePrice??"",
    trackStock:!!p.trackStock,lowStockThreshold:p.lowStockThreshold??5,reorderQuantity:p.reorderQuantity??12});
  const [stocks,setStocks]=useState<Record<number,string>>(Object.fromEntries(p.variants.map((v:any)=>[v.id,String(v.stock??0)])));
  const inp="border rounded px-2 py-1 w-full";
  return <Card className="p-4 space-y-3">
    <div className="flex flex-wrap gap-3 items-center">
      <input type="checkbox" aria-label={`Select ${p.name}`} checked={selected} onChange={e=>onSelect(e.target.checked)}/>
      {p.imageUrl&&<img src={p.imageUrl} alt="" className="w-12 h-12 object-contain rounded"/>}
      <div className="flex-1 min-w-40"><b>{p.name}</b><p className="text-sm text-muted-foreground">{p.status} · stock {p.totalStock}{p.lowStock?" · ⚠ LOW":""}</p></div>
      {p.supplierUrl&&<a className="legz-btn legz-btn--secondary" href={p.supplierUrl} target="_blank" rel="noreferrer">Order from {p.supplierName??"supplier"} ↗</a>}
    </div>
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
      <label>Price $<input className={inp} value={f.basePrice} onChange={e=>setF({...f,basePrice:e.target.value})}/></label>
      <label>Supplier<input className={inp} value={f.supplierName} onChange={e=>setF({...f,supplierName:e.target.value})}/></label>
      <label>Supplier link<input className={inp} placeholder="https://…" value={f.supplierUrl} onChange={e=>setF({...f,supplierUrl:e.target.value})}/></label>
      <label>Supplier SKU<input className={inp} value={f.supplierSku} onChange={e=>setF({...f,supplierSku:e.target.value})}/></label>
      <label>Supplier cost $<input className={inp} value={f.supplierCost} onChange={e=>setF({...f,supplierCost:e.target.value})}/></label>
      <label>Sale price $<input className={inp} value={f.supplierSalePrice} onChange={e=>setF({...f,supplierSalePrice:e.target.value})}/></label>
      <label>Alert at stock ≤<input className={inp} type="number" value={f.lowStockThreshold} onChange={e=>setF({...f,lowStockThreshold:Number(e.target.value)})}/></label>
      <label>Reorder qty<input className={inp} type="number" value={f.reorderQuantity} onChange={e=>setF({...f,reorderQuantity:Number(e.target.value)})}/></label>
    </div>
    <div className="flex flex-wrap gap-2 text-sm items-center">
      <label><input type="checkbox" checked={f.trackStock} onChange={e=>setF({...f,trackStock:e.target.checked})}/> Track stock & alert me</label>
      {p.variants.map((v:any)=><label key={v.id}>{v.name} <input className="border rounded px-2 py-1 w-16" type="number" value={stocks[v.id]??0}
        onChange={e=>setStocks({...stocks,[v.id]:e.target.value})}/></label>)}
      <button className="legz-btn legz-btn--primary" onClick={()=>onSave({id:p.id,basePrice:Number(f.basePrice),
        supplierName:f.supplierName||null,supplierUrl:f.supplierUrl||null,supplierSku:f.supplierSku||null,
        supplierCost:f.supplierCost===""?null:Number(f.supplierCost),supplierSalePrice:f.supplierSalePrice===""?null:Number(f.supplierSalePrice),
        trackStock:f.trackStock,lowStockThreshold:f.lowStockThreshold,reorderQuantity:f.reorderQuantity,
        variantStock:p.variants.map((v:any)=>({id:v.id,stock:Number(stocks[v.id]??0)}))})}>Save</button>
    </div>
  </Card>;
}

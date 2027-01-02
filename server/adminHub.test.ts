import { describe, expect, it } from "vitest";
import { normalizeLayout, lowStockAlerts, supplierSaleAlerts, invoiceTotals, isSafeSupplierUrl } from "./adminHub";
describe("admin hub", () => {
  it("layout dedupes, drops unknown, appends missing", () => {
    const l = normalizeLayout([{id:"orders",visible:false},{id:"orders"},{id:"nope"}]);
    expect(l[0]).toEqual({id:"orders",visible:false}); expect(l).toHaveLength(8);
  });
  it("low stock only tracked at/below threshold", () => {
    const a = lowStockAlerts([
      {productId:1,productName:"Tee",variantId:1,variantName:"M",stock:2,trackStock:true,threshold:5,supplierUrl:"https://s.example/x"},
      {productId:1,productName:"Tee",variantId:2,variantName:"L",stock:0,trackStock:false,threshold:5},
      {productId:1,productName:"Tee",variantId:3,variantName:"XL",stock:9,trackStock:true,threshold:5}]);
    expect(a).toHaveLength(1); expect(a[0].supplierUrl).toContain("s.example");
  });
  it("supplier sale manual flag, expired excluded", () => {
    expect(supplierSaleAlerts([{id:1,name:"Blank",supplierCost:"10",supplierSalePrice:"7"}])).toHaveLength(1);
    expect(supplierSaleAlerts([{id:1,name:"Blank",supplierCost:"10",supplierSalePrice:"7",supplierSaleEndsAt:"2020-01-01"}])).toHaveLength(0);
    expect(supplierSaleAlerts([{id:1,name:"Blank",supplierCost:"10",supplierSalePrice:"12"}])).toHaveLength(0);
  });
  it("invoice totals + url safety", () => {
    expect(invoiceTotals({subtotal:"11",shippingCost:"15",taxCost:"1.10",total:"27.10",refundedCents:500}).balanceCents).toBe(2210);
    expect(isSafeSupplierUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeSupplierUrl("https://supplier.example/item")).toBe(true);
  });
});

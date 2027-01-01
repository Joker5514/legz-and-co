import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { publicProduct } from "./db";
import { isValidSquareRefund } from "./payments";
import { securityHeaders } from "./_core/security";

describe("completion server lane", () => {
  it("publicProduct strips Square import identity, coalesces image", () => {
    const p = publicProduct({ id:1, name:"Tee", imageUrl:null, squareImageUrl:"/x.webp", squareItemId:"sq1", squareImportHash:"h", squareImportedAt:new Date() });
    expect(p.imageUrl).toBe("/x.webp");
    expect(p).not.toHaveProperty("squareItemId");
    expect(p).not.toHaveProperty("squareImportHash");
  });
  it("refund validation rejects $0, negative, non-USD, fractional", () => {
    expect(isValidSquareRefund({id:"r",amount_money:{amount:100,currency:"USD"}})).toBe(true);
    expect(isValidSquareRefund({id:"r",amount_money:{amount:0,currency:"USD"}})).toBe(false);
    expect(isValidSquareRefund({id:"r",amount_money:{amount:-5,currency:"USD"}})).toBe(false);
    expect(isValidSquareRefund({id:"r",amount_money:{amount:100,currency:"EUR"}})).toBe(false);
    expect(isValidSquareRefund({id:"r",amount_money:{amount:10.5,currency:"USD"}})).toBe(false);
  });
  it("CSP frame-ancestors none + X-Frame-Options DENY", () => {
    const headers: Record<string,string> = {};
    const res:any={setHeader:(k:string,v:string)=>{headers[k]=v},removeHeader:()=>{}};
    securityHeaders({} as any)({} as any,res,()=>{});
    expect(headers["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(headers["X-Frame-Options"]).toBe("DENY");
  });
  it("unlicensed manus runtime removed from package + vite config", () => {
    expect(readFileSync("package.json","utf8")).not.toContain("vite-plugin-manus-runtime");
    expect(readFileSync("vite.config.ts","utf8")).not.toContain("vitePluginManusRuntime");
  });
});

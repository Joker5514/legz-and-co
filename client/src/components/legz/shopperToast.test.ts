import { describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { toast } from "sonner";
import { shopperToast } from "./shopperToast";

describe("shopper toast convention", () => {
  it("uses success and error channels without inventing money", () => {
    shopperToast.success("Removed Crown graphic tee");
    shopperToast.error("Couldn't remove that item. Please try again.");
    expect(toast.success).toHaveBeenCalledWith("Removed Crown graphic tee");
    expect(toast.error).toHaveBeenCalledWith("Couldn't remove that item. Please try again.");
  });
});

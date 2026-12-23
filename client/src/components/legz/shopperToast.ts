import { toast } from "sonner";

/**
 * Shopper toast convention for the money path.
 * Success says what happened. Errors stay generic and say what to do next.
 * Server messages are not shown here; checkout BAD_REQUEST is the exception
 * and is handled on the checkout screen, not in this helper.
 */
export const shopperToast = {
  success(message: string) {
    toast.success(message);
  },
  error(message: string) {
    toast.error(message);
  },
};

// Stand-in for the `stripe` package in tests: no network, predictable answers.
export const stripeCalls: { type: string; params: unknown; options?: unknown }[] = [];
export const stripeBehaviour = { refundStatus: "pending" as "pending" | "succeeded" | "failed" };
let counter = 0;

export default class Stripe {
  constructor(readonly key: string) {}
  checkout = {
    sessions: {
      create: async (params: unknown, options?: unknown) => {
        stripeCalls.push({ type: "checkout", params, options });
        counter += 1;
        return { id: `cs_test_${counter}`, url: `https://checkout.stripe.test/cs_test_${counter}` };
      },
    },
  };
  refunds = {
    create: async (params: unknown, options?: unknown) => {
      stripeCalls.push({ type: "refund", params, options });
      counter += 1;
      return { id: `re_test_${counter}`, status: stripeBehaviour.refundStatus, failure_reason: null };
    },
  };
  webhooks = {
    constructEventAsync: async (rawBody: string, signature: string, secret: string) => {
      if (signature !== `valid:${secret}`) throw new Error("bad signature");
      return JSON.parse(rawBody);
    },
  };
}

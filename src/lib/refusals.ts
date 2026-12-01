import { z } from "zod";

// A request the desktop companion turned away, as reported by its authenticated /health reply.
const refusalSchema = z.object({
  time: z.string().max(40),
  reason: z.enum(["host", "no-origin", "origin", "token", "no-token", "method"]),
  method: z.string().max(160),
  path: z.string().max(160),
  origin: z.string().max(160),
  host: z.string().max(160),
  count: z.number().int().min(1),
});
export type Refusal = z.infer<typeof refusalSchema>;

export function parseRefusals(value: unknown): Refusal[] {
  const parsed = z.array(refusalSchema).max(5).safeParse(value);
  return parsed.success ? parsed.data : [];
}

export function describeRefusal(refusal: Refusal): string {
  if (refusal.reason === "host")
    return `It was addressed to ${refusal.host || "an unknown address"} instead of 127.0.0.1:3344.`;
  if (refusal.reason === "no-origin")
    return "It did not say which website sent it. A website's quick \"is ptzIP running\" check looks like this.";
  if (refusal.reason === "token")
    return "The pairing token it sent does not match this ptzIP app. Copy the token above into the website again.";
  if (refusal.reason === "no-token") return "It did not send a pairing token.";
  if (refusal.reason === "method") return "It was not sent as a POST request.";
  return `${refusal.origin} is not on ptzIP's list of trusted websites.`;
}

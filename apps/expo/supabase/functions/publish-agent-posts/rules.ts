/** What to do with a waiting post after one try. Pure: `npx tsx --test rules.test.ts`. */

export interface Answer { ok: boolean; message: string }

export type Step = { do: "done" } | { do: "wait"; message: string } | { do: "give_up"; message: string };

/**
 * The relay takes an agent's event only within 600 seconds of its date (OSP-16 section 6.1), and a
 * new permission needs a few minutes to reach it. So a refusal is normal at first; shortly before
 * the ten minutes are over there is no point in trying again.
 */
export const GIVE_UP_AFTER = 540;

export function nextStep(createdAt: number, now: number, answer: Answer | undefined): Step {
  if (answer?.ok || answer?.message.startsWith("duplicate:")) return { do: "done" };
  const message = answer?.message || "no answer";
  return now - createdAt >= GIVE_UP_AFTER ? { do: "give_up", message } : { do: "wait", message };
}

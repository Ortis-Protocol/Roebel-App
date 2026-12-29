/** Reading the model's answer. Pure: run the tests with `npx tsx --test verdict.test.ts`. */

const LABELS = ['clean', 'hate', 'sexual', 'harassment', 'spam_ad', 'off_topic', 'other_bad'] as const;
export type ModerationLabel = (typeof LABELS)[number];

/** `checked: false` = nobody looked at the post. It must never count as clean. */
export type Verdict =
  | { checked: true; label: ModerationLabel; reason: string }
  | { checked: false; why: string };

/** Start of posts.moderation_reason while a check has failed; import-app-posts retries on it. */
export const UNCHECKED_PREFIX = 'unchecked: ';

export const unchecked = (why: string): Verdict => ({ checked: false, why });

export function parseVerdict(raw: string): Verdict {
  // The model may wrap the object in a code fence or a sentence.
  const object = raw.match(/\{[\s\S]*\}/)?.[0];
  if (!object) return unchecked('no verdict in answer');
  try {
    const parsed = JSON.parse(object);
    const label = LABELS.find((l) => l === parsed?.label);
    if (!label) return unchecked('unknown label');
    return { checked: true, label, reason: String(parsed.reason || '').slice(0, 200) };
  } catch {
    return unchecked('unreadable answer');
  }
}

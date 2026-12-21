// "Mitglied werden": rules shared by /api/org-members. Pure functions only (tested with node:test).

export type MembershipStatus = "pending" | "active" | "declined" | "left" | "removed";
export type Decision = "approve" | "decline" | "remove";

export const MAX_QUESTIONS = 3;
export const MAX_QUESTION_CHARS = 140;
export const MAX_ANSWER_CHARS = 500;
export const MAX_WELCOME_CHARS = 1000;

export type MembershipSettings = {
  enabled: boolean;
  require_approval: boolean;
  questions: string[];
  welcome_message: string | null;
};

export const DEFAULT_SETTINGS: MembershipSettings = {
  enabled: false, require_approval: true, questions: [], welcome_message: null,
};

/** Reads a stored settings row (or none) into the shape the app gets. */
export function settingsFromRow(row: Partial<Record<keyof MembershipSettings, unknown>> | null | undefined): MembershipSettings {
  if (!row) return { ...DEFAULT_SETTINGS };
  const questions = Array.isArray(row.questions) ? row.questions.filter((q): q is string => typeof q === "string") : [];
  return {
    enabled: row.enabled === true,
    require_approval: row.require_approval !== false,
    questions: questions.slice(0, MAX_QUESTIONS),
    welcome_message: typeof row.welcome_message === "string" && row.welcome_message.trim() ? row.welcome_message : null,
  };
}

/** Validates the admin's settings form. Empty questions are dropped; text is trimmed. */
export function parseSettings(input: Record<string, unknown>): { ok: true; value: MembershipSettings } | { ok: false; message: string } {
  const raw = Array.isArray(input.questions) ? input.questions : [];
  const questions = raw.map((q) => (typeof q === "string" ? q.trim() : "")).filter((q) => q.length > 0);
  if (questions.length > MAX_QUESTIONS) return { ok: false, message: `Höchstens ${MAX_QUESTIONS} Fragen.` };
  if (questions.some((q) => q.length > MAX_QUESTION_CHARS)) {
    return { ok: false, message: `Eine Frage darf höchstens ${MAX_QUESTION_CHARS} Zeichen haben.` };
  }
  const welcome = typeof input.welcome_message === "string" ? input.welcome_message.trim() : "";
  if (welcome.length > MAX_WELCOME_CHARS) return { ok: false, message: `Die Willkommensnachricht darf höchstens ${MAX_WELCOME_CHARS} Zeichen haben.` };
  return {
    ok: true,
    value: {
      enabled: input.enabled === true,
      require_approval: input.require_approval !== false,
      questions,
      welcome_message: welcome || null,
    },
  };
}

/**
 * Pairs the answers with the org's current questions. Every question needs an answer: the org
 * asked it to decide, and an empty answer only leads to a follow-up message.
 */
export function parseAnswers(questions: string[], input: unknown): { ok: true; value: { q: string; a: string }[] } | { ok: false; message: string } {
  const raw = Array.isArray(input) ? input : [];
  const answers: { q: string; a: string }[] = [];
  for (let i = 0; i < questions.length; i++) {
    const a = typeof raw[i] === "string" ? (raw[i] as string).trim() : "";
    if (!a) return { ok: false, message: "Bitte beantworte alle Fragen." };
    if (a.length > MAX_ANSWER_CHARS) return { ok: false, message: `Eine Antwort darf höchstens ${MAX_ANSWER_CHARS} Zeichen haben.` };
    answers.push({ q: questions[i], a });
  }
  return { ok: true, value: answers };
}

/**
 * What a join request does, given the person's current row. Someone who left may come back; a
 * declined or removed person may not ask again on their own (the org would be asked over and
 * over): they contact the org instead.
 */
export function joinOutcome(current: MembershipStatus | null, requireApproval: boolean):
  { ok: true; status: "pending" | "active" } | { ok: false; code: "ALREADY_MEMBER" | "ALREADY_PENDING" | "BLOCKED"; message: string } {
  if (current === "active") return { ok: false, code: "ALREADY_MEMBER", message: "Du bist schon Mitglied." };
  if (current === "pending") return { ok: false, code: "ALREADY_PENDING", message: "Deine Anfrage liegt schon bei der Organisation." };
  if (current === "declined" || current === "removed") {
    return { ok: false, code: "BLOCKED", message: "Bitte wende dich direkt an die Organisation." };
  }
  return { ok: true, status: requireApproval ? "pending" : "active" };
}

/** The status an admin decision leads to, or null when it does not apply to the current state. */
export function decisionOutcome(current: MembershipStatus | null, decision: Decision): MembershipStatus | null {
  if (decision === "approve") return current === "pending" ? "active" : null;
  if (decision === "decline") return current === "pending" ? "declined" : null;
  return current === "active" ? "removed" : null;
}

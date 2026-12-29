/** The Ortis app cuts imported posts here. Longer text would lose its end there unnoticed. */
export const POST_LIMIT = 500;
/** Replies are not imported, so only our own limit applies. */
export const REPLY_LIMIT = 2000;

/** Characters left, negative when too long. Counts what is sent: without outer whitespace. */
export const charsLeft = (text: string, limit: number): number => limit - text.trim().length;

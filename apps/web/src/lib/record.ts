import { RecordClient, type EventFilters, type RecordEvent } from "@ortis-protocol/record-client";
export { hasSupabase } from "@/lib/supabase";

/** The place this site is about, as an Amtlicher Gemeindeschlüssel. Default Röbel/Müritz. */
const HOME_AGS = process.env.NEXT_PUBLIC_HOME_AGS ?? "13071124";

/** OSP-18: a node can serve several towns. A post with exactly one other place label is not ours to show. */
function isHere(ev: RecordEvent): boolean {
  if (ev.kind !== 1) return true;
  const labels = ev.tags.filter((t) => t[0] === "l" && t[2] === "de.ags" && t[1]);
  return labels.length !== 1 || labels[0][1] === HOME_AGS;
}

class HomeRecordClient extends RecordClient {
  override async events(filters: EventFilters): Promise<RecordEvent[]> {
    return (await super.events(filters)).filter(isHere);
  }
}

/** The node's public index — the read path of record mode. Default is Röbel's
 * own node, so a bare fork shows exactly the town's public record. */
export const recordClient = new HomeRecordClient(
  process.env.NEXT_PUBLIC_NODE_INDEX_URL ?? "https://index.roebel.app",
);

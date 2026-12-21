// Every tool pack, registered once by registry.ensurePacks(). Static imports
// only; each pack exports `register(registry)` and calls registry.registerTool.
import type { ToolRegistry } from "../types";
import * as chat from "./chat";
import * as memory from "../memory";
import * as actionsTest from "./actions-test";
import * as roebelRead from "./roebel-read";
import * as userPrivate from "./user-private";
import * as schedule from "./schedule";
import * as liveCard from "./live-card";
import * as contentCards from "./content-cards";
import * as web from "./web";
import * as connectors from "./connectors";
import * as tasks from "./tasks";
import * as actions from "./actions";
import * as mittagstisch from "./mittagstisch";
import * as money from "./money";
import * as images from "./images";
import * as look from "./look";
import * as media from "./media";
import * as eventRequests from "./event-requests";
import * as reports from "./reports";
import * as place from "./place";
import * as shop from "./shop";
import * as persona from "../../persona/runtime";

const PACKS: { register: (registry: ToolRegistry) => void }[] = [
  chat, memory, roebelRead, userPrivate, schedule, liveCard, contentCards, web, actionsTest, tasks, connectors, actions, mittagstisch, money, images, look, media, eventRequests, reports, place, shop, persona,
];

export function registerAllPacks(registry: ToolRegistry): void {
  for (const pack of PACKS) pack.register(registry);
}

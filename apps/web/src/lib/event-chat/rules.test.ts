// npx tsx --test src/lib/event-chat/rules.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { chatName, cleanBody, groupReactions, isEmoji, mentionsMecky, parsePhotos, photoFolder, previewText, withoutMention } from "./rules";

const EVENT = "65e89958-0000-4000-8000-000000000001";
const MEMBER = "65e89958-0000-4000-8000-000000000002";
const FILE = "65e89958-0000-4000-8000-000000000003.jpg";
const folder = photoFolder(EVENT, MEMBER);

test("photos are only accepted from the sender's own folder", () => {
  assert.deepEqual(parsePhotos([{ path: `${folder}/${FILE}`, w: 1200.4, h: 900 }], folder), [{ path: `${folder}/${FILE}`, w: 1200, h: 900 }]);
  assert.equal(parsePhotos([{ path: `${EVENT}/someone-else/${FILE}` }], folder), null);
  assert.equal(parsePhotos([{ path: `${folder}/../x/${FILE}` }], folder), null);
  assert.equal(parsePhotos([{ path: "https://example.com/a.jpg" }], folder), null);
  assert.equal(parsePhotos(Array(7).fill({ path: `${folder}/${FILE}` }), folder), null);
  assert.deepEqual(parsePhotos(undefined, folder), []);
});

test("reactions must be an emoji", () => {
  for (const e of ["👍", "❤️", "👩‍👩‍👧", "🇩🇪", "👋🏽"]) assert.equal(isEmoji(e), true, e);
  for (const e of ["", "hallo", "👍 ja", "<b>", "1", null]) assert.equal(isEmoji(e), false, String(e));
});

test("reactions are grouped per message and know the viewer", () => {
  const g = groupReactions([
    { message_id: "a", member_id: "1", emoji: "👍" },
    { message_id: "a", member_id: "2", emoji: "👍" },
    { message_id: "b", member_id: "2", emoji: "🎉" },
  ], "1");
  assert.deepEqual(g.get("a"), [{ emoji: "👍", count: 2, mine: true }]);
  assert.deepEqual(g.get("b"), [{ emoji: "🎉", count: 1, mine: false }]);
});

test("names never show a wallet address", () => {
  assert.equal(chatName({ username: "0xc49de63ccfee", display_name: "Anna" }), "Anna");
  assert.equal(chatName({ username: "0xc49de63ccfee" }), "Mitglied");
  assert.equal(chatName(null), "Mitglied");
});

test("preview and body", () => {
  assert.equal(previewText("", 3), "📷 3 Fotos");
  assert.equal(previewText("Hallo\n\nzusammen", 1), "Hallo zusammen");
  assert.equal(previewText("x".repeat(200), 0).length, 140);
  assert.equal(cleanBody("  a\r\n\n\n\nb "), "a\n\nb");
  assert.equal(cleanBody(5), "");
});

test("Mecky is addressed with @Mecky as a word of its own", () => {
  for (const yes of ["@Mecky wann geht es los?", "Sag mal @mecky, gibt es Parkplätze?", "Danke!\n@MECKY: und morgen?", "(@Mecky)"]) {
    assert.equal(mentionsMecky(yes), true, yes);
  }
  for (const no of ["Mecky weiß das", "@meckyfan kommt auch", "schreib an info@mecky.de", "@@mecky", ""]) {
    assert.equal(mentionsMecky(no), false, no);
  }
});

test("the address is taken out of the question", () => {
  assert.equal(withoutMention("@Mecky, wann geht es los?"), "wann geht es los?");
  assert.equal(withoutMention("Sag mal @mecky gibt es Parkplätze?"), "Sag mal gibt es Parkplätze?");
  assert.equal(withoutMention("@Mecky"), "");
});

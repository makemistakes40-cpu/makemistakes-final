import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryMongo } from "./routeFixtures/memoryMongo.mjs";
import {
  appendNovaConversationMessage,
  claimNovaCreditRequest,
  getOrCreateNovaConversation,
  releaseNovaCreditClaim,
} from "../../src/lib/nova/conversations.ts";

test("a conversation is saved and restored for one student and one project only", async () => {
  const db = createMemoryMongo();
  const all = await Promise.all(Array.from({ length: 8 }, () => getOrCreateNovaConversation(db, "a", "P000001")));
  assert.equal(new Set(all.map((item) => item.conversationId)).size, 1);
  const { conversationId } = all[0];
  await appendNovaConversationMessage(db, "a", "P000001", conversationId, "user", "Why do we need a QA engineer?");
  await appendNovaConversationMessage(db, "a", "P000001", conversationId, "assistant", "To find problems early.");

  const restored = await getOrCreateNovaConversation(db, "a", "P000001");
  assert.deepEqual(restored.messages.map(({ role }) => role), ["user", "assistant"]);
  for (const [userId, problemId] of [["b", "P000001"], ["a", "P000002"]]) {
    const other = await getOrCreateNovaConversation(db, userId, problemId);
    assert.notEqual(other.conversationId, conversationId);
    assert.deepEqual(other.messages, []);
    await assert.rejects(appendNovaConversationMessage(db, userId, problemId, conversationId, "user", "Mine?"));
  }
});

test("secret keys are removed and only the newest messages come back", async () => {
  const db = createMemoryMongo();
  const { conversationId } = await getOrCreateNovaConversation(db, "a", "P000001");
  const say = (text) => appendNovaConversationMessage(db, "a", "P000001", conversationId, "user", text);
  await say("Use this API key: ghp_123456789012345678901234567890123456");
  assert.doesNotMatch(JSON.stringify(db.docs("nova_conversation_messages")), /ghp_1234567890/);
  for (let index = 0; index < 20; index++) await say(`Message ${index}`);
  const { messages } = await getOrCreateNovaConversation(db, "a", "P000001");
  assert.equal(messages.length, 12);
  assert.equal(messages.at(-1).content, "Message 19");
});

test("the same question can't be answered twice at the same time", async () => {
  const db = createMemoryMongo();
  await getOrCreateNovaConversation(db, "a", "P000001");
  const claim = (id) => claimNovaCreditRequest(db, "a", "P000001", id);
  assert.equal(await claim("one"), true);
  assert.equal(await claim("one"), false);
  assert.equal(await claim("two"), true);
  assert.equal(await releaseNovaCreditClaim(db, "a", "P000001", "one"), true);
  assert.equal(await claim("one"), true);
});

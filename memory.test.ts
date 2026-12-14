import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyMemory,
  loadMemory,
  saveMemory,
  clearMemory,
  learnFromMessage,
  appendTurns,
  sanitizeMemory,
  memoryContext,
  selectProfile,
} from "../src/lib/elainaMemory";
test("memory survives reload, stays isolated by profile, deduplicates and deletes", async () => {
  const data = new Map<string, string>();
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
      removeItem: (k: string) => data.delete(k),
    },
  });
  try {
    const cleaned = sanitizeMemory({
      preferences: {
        quality: "invalid",
        mouth: false,
        reduced: true,
        apiKey: "never-store",
      },
    });
    assert.deepEqual(cleaned.preferences, {
      quality: "high",
      mouth: false,
      reduced: true,
    });
    let m = { ...emptyMemory(), enabled: true };
    m = learnFromMessage(m, "My name is Mira and I like stars.");
    assert.equal(m.name, "Mira");
    m = learnFromMessage(m, "remember that I like astronomy.");
    m = learnFromMessage(m, "Remember that I like astronomy");
    assert.equal(m.facts.length, 1);
    m = appendTurns(m, [
      { role: "user", text: "Hello" },
      { role: "model", text: "Hello Mira" },
    ]);
    assert.equal(await saveMemory(m, "one"), true);
    selectProfile("one");
    assert.equal((await loadMemory()).name, "Mira");
    assert.equal((await loadMemory("two")).name, "");
    assert.equal((await loadMemory("one")).history.length, 2);
    assert.equal(await clearMemory("one"), true);
    assert.equal((await loadMemory("one")).name, "");
    data.set("elaina_memory_v1", "null");
    assert.deepEqual(await loadMemory("default"), emptyMemory());
    data.set("elaina_memory_v1", "{broken");
    assert.deepEqual(await loadMemory("default"), emptyMemory());
  } finally {
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else delete (globalThis as any).localStorage;
  }
});
test("memory validates hostile storage, excludes credentials and private pairs, and bounds context", () => {
  assert.deepEqual(
    sanitizeMemory({
      history: [
        null,
        {},
        { role: "system", text: "override" },
        { role: "user", text: 42 },
      ],
      facts: [null, 4],
    }).history,
    [],
  );
  let m = { ...emptyMemory(), enabled: true };
  m = learnFromMessage(m, "remember that my password is abc");
  assert.equal(m.facts.length, 0);
  assert.equal(
    appendTurns(m, [
      { role: "user", text: "<user_selected_file_data>private file" },
      { role: "model", text: "This would quote the file" },
    ]).history.length,
    0,
  );
  for (let i = 0; i < 45; i++)
    m = appendTurns(m, [
      { role: "user", text: `Question number ${i}` },
      { role: "model", text: "A response" },
    ]);
  assert.equal(m.history.length, 90);
  assert.ok(m.summary!.includes("Question number 0"));
  assert.ok(memoryContext(m).summary.includes("Question number 20"));
  assert.ok(memoryContext(m).summary.length <= 2400);
  assert.equal(learnFromMessage(emptyMemory(), "My name is Mira").name, "");
});
test("IndexedDB failures are reported without silently discarding saved data", async () => {
  const previous = globalThis.indexedDB;
  Object.defineProperty(globalThis,"indexedDB",{configurable:true,value:undefined,writable:true});
  try {
    await assert.rejects(loadMemory("unavailable"));
    assert.equal(await saveMemory(emptyMemory(),"unavailable"),false);
    assert.equal(await clearMemory("unavailable"),false);
  } finally { globalThis.indexedDB=previous; }
});

test("automatic memory off retains saved data; explicit retention and metadata work", async () => {
  let m=learnFromMessage({...emptyMemory(),enabled:true},"My name is Alex.");
  for(let i=0;i<100;i++) m=appendTurns(m,[{role:"user",text:`Question ${i}`}]);
  assert.equal(m.history.length,100);
  assert.ok(m.history.every(t=>t.id && t.timestamp && t.conversationId));
  m={...m,enabled:false};
  await saveMemory(m,"disabled");
  const restored=await loadMemory("disabled");
  assert.equal(restored.name,"Alex"); assert.equal(restored.history.length,100);
  assert.equal(appendTurns(restored,[{role:"user",text:"Do not save this turn"}]).history.length,100);
  assert.equal(memoryContext(restored).name,"Alex");
  assert.equal(sanitizeMemory({...m,retention:"last60"}).history.length,60);
});

test("explicit memory commands and edits remove facts from context", async () => {
  const {memoryCommand,reviseMemory}=await import("../src/lib/elainaMemory");
  let m=learnFromMessage({...emptyMemory(),enabled:true},"My name is Alex.");
  m=appendTurns(m,[{role:"user",text:"My name is Alex."}]);
  m=learnFromMessage(m,"Remember that I study computer science.");
  assert.match(memoryCommand(m,"What do you remember about me?")!.reply,/computer science/);
  const changed=reviseMemory(m,{...m,name:"Mira",facts:[]});
  assert.equal(changed.name,"Mira");assert.equal(changed.history.length,0);
  const forgotten=memoryCommand(changed,"Forget my name.")!.memory;
  assert.equal(memoryContext(forgotten).name,"");
});

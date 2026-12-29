import assert from "node:assert/strict";
import test from "node:test";

import { readGroups } from "../lib/d1-read-batch.ts";

test("returned D1 errors and malformed results are not successful empty reads", async () => {
  for (const bad of [{success:false,error:"daily read limit exceeded",results:[]}, {}, {results:[null]}, {results:"wrong"}]) {
    const ok = {results:[{ok:1}]};
    const group = value => ({all:async()=>value});
    const groups = {a:[group(ok)], b:[group(bad)], c:[group(ok),group(bad)], off:[]};
    for (const isolate of [false,true]) {
      let calls = 0;
      const result = await readGroups({batch:async statements => {
        if (++calls === 1 && isolate) throw new Error('batch rejected');
        return Promise.all(statements.map(s => s.all()));
      }},groups);
      assert.deepEqual(result.failedGroups.sort(), ['b','c']);
      assert.deepEqual(result.rows, {a:ok.results,b:[],c:[],off:[]});
      assert.equal(result.roundTrips,isolate ? 4 : 1);
    }
  }
});

/**
 * A counting D1 double. Every `all()` on a statement and every `batch()` on
 * the client is one Worker → D1 round trip, which is the only cost this
 * module exists to bound.
 */
function makeClient({ failing = [] } = {}) {
  const trips = [];
  const client = {
    prepare(sql) {
      return {
        sql,
        async all() {
          trips.push({ kind: "all", sql });
          if (failing.includes(sql)) throw new Error(`boom: ${sql}`);
          return { results: [{ sql }] };
        },
      };
    },
    async batch(statements) {
      trips.push({ kind: "batch", count: statements.length });
      const broken = statements.find((statement) => failing.includes(statement.sql));
      if (broken) throw new Error(`batch rejected by ${broken.sql}`);
      return statements.map((statement) => ({ results: [{ sql: statement.sql }] }));
    },
  };
  return { client, trips };
}

test("every group leaves in one batch and comes back split per group, in order", async () => {
  const { client, trips } = makeClient();
  const result = await readGroups(client, {
    sources: [client.prepare("s")],
    realtime: [client.prepare("r")],
    probes: [client.prepare("p1"), client.prepare("p2"), client.prepare("p3")],
    tail: [client.prepare("t")],
  });
  assert.equal(result.mode, "batch");
  assert.equal(result.roundTrips, 1);
  assert.deepEqual(trips, [{ kind: "batch", count: 6 }], "exactly one D1 request for the whole read path");
  assert.deepEqual(result.rows.sources, [{ sql: "s" }]);
  assert.deepEqual(result.rows.realtime, [{ sql: "r" }]);
  assert.deepEqual(result.rows.probes, [{ sql: "p1" }, { sql: "p2" }, { sql: "p3" }]);
  assert.deepEqual(result.rows.tail, [{ sql: "t" }]);
});

test("a rejected batch isolates the broken group and keeps every other group's rows", async () => {
  // D1 batches are atomic: one bad statement rejects the whole batch. The old
  // route's safeAll turned that one statement into an empty list and kept the
  // page up; the fallback must do exactly that and nothing less.
  const { client, trips } = makeClient({ failing: ["broken"] });
  const result = await readGroups(client, {
    sources: [client.prepare("s")],
    broken: [client.prepare("broken")],
    probes: [client.prepare("p1"), client.prepare("p2")],
  });
  assert.equal(result.mode, "isolated");
  assert.deepEqual(result.failedGroups,['broken']);
  assert.deepEqual(result.skippedGroups,[]);
  assert.deepEqual(result.rows.sources, [{ sql: "s" }], "a healthy single statement still answers");
  assert.deepEqual(result.rows.broken, [], "the broken statement becomes an empty list, never a thrown page");
  assert.deepEqual(result.rows.probes, [{ sql: "p1" }, { sql: "p2" }], "a healthy multi-statement group is re-read as its own batch");
  assert.equal(trips[0].kind, "batch", "the single batch is always tried first");
  assert.equal(trips[0].count, 4);
  // The fallback is one concurrent wave — one request per group — never the
  // old serial chain of awaits.
  assert.equal(result.roundTrips, 1 + 3);
  assert.deepEqual(trips.slice(1).map((trip) => trip.kind).sort(), ["all", "all", "batch"]);
});

test("a broken multi-statement group in the fallback becomes an empty list on its own", async () => {
  const { client } = makeClient({ failing: ["p2"] });
  const result = await readGroups(client, {
    sources: [client.prepare("s")],
    probes: [client.prepare("p1"), client.prepare("p2")],
  });
  assert.equal(result.mode, "isolated");
  assert.deepEqual(result.rows.sources, [{ sql: "s" }]);
  assert.deepEqual(result.rows.probes, []);
});

test("a short batch answer is treated as a failure rather than misaligned rows", async () => {
  const { client } = makeClient();
  client.batch = async () => [{ results: [{ sql: "only-one" }] }];
  const result = await readGroups(client, {
    a: [client.prepare("a")],
    b: [client.prepare("b")],
  });
  // The fallback re-reads singles through all(), which the double still serves.
  assert.equal(result.mode, "isolated");
  assert.deepEqual(result.rows.a, [{ sql: "a" }]);
  assert.deepEqual(result.rows.b, [{ sql: "b" }]);
});

test("no statements means no request at all", async () => {
  const { client, trips } = makeClient();
  const result = await readGroups(client, {});
  assert.deepEqual(trips, []);
  assert.equal(result.roundTrips, 0);
});

test('an optional statement ceiling includes failed batches and distinguishes skipped or failed groups from empty data',async()=>{
  const {client,trips}=makeClient({failing:['broken']});
  const result=await readGroups(client,{a:[client.prepare('a')],broken:[client.prepare('broken')],b:[client.prepare('b')],c:[client.prepare('c')]},{maxStatements:6});
  assert.equal(result.statementsAttempted,6);
  assert.deepEqual(result.failedGroups,['broken']);
  assert.deepEqual(result.skippedGroups,['b','c']);
  assert.equal(trips.reduce((n,t)=>n+(t.kind==='batch'?t.count:1),0),6);
  assert.deepEqual(result.rows.a,[{sql:'a'}]);
});

test("account-wide read exhaustion never fans out into isolated retries", async () => {
  for (const message of ["Your account has exceeded D1's free tier daily row read limit",
    "7500_YOUR_ACCOUNT_HAS_EXCEEDED_D1_S_FREE_TIER_DAILY_ROW_READ_"]) {
    const {client,trips} = makeClient();
    client.batch = async () => {
      trips.push("batch");
      throw new Error("D1_ERROR", {cause: new Error(message)});
    };
    const result = await readGroups(client, { a: [client.prepare("a")], off: [], b: [client.prepare("b")] });
    assert.deepEqual(trips, ["batch"]);
    assert.equal(result.roundTrips, 1);
    assert.equal(result.statementsAttempted, 2);
    assert.deepEqual(result.failedGroups, ["a","b"]);
    assert.deepEqual(result.rows, {a:[],off:[],b:[]});
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  summarise,
  createStatusMonitor,
  resourceStatuses,
} from "../src/status.js";

const page = {
  publicGroupList: [
    {
      monitorList: [
        { id: 1, name: "A" },
        { id: 2, name: "B" },
      ],
    },
  ],
};
const beats = (a, b) => ({
  heartbeatList: { 1: [{ status: a }], 2: [{ status: b }] },
});

test("status summary reports ok, degraded, down and maintenance", () => {
  assert.equal(summarise(page, beats(1, 1)).state, "ok");
  const degraded = summarise(page, beats(1, 0));
  assert.equal(degraded.state, "degraded");
  assert.deepEqual(degraded.down, ["B"]);
  assert.equal(summarise(page, beats(0, 0)).state, "down");
  assert.equal(summarise(page, beats(1, 3)).state, "maintenance");
  assert.equal(summarise(page, { heartbeatList: {} }), null);
});

test("status monitor caches results and hides status when the source fails", async () => {
  let calls = 0;
  const ok = async (url) => {
    calls++;
    return {
      ok: true,
      json: async () => (url.includes("heartbeat") ? beats(1, 1) : page),
    };
  };
  const monitor = createStatusMonitor("https://kuma.example/status/demo", ok);
  assert.equal((await monitor.current()).state, "ok");
  await monitor.current();
  assert.equal(calls, 2);
  const failing = createStatusMonitor("https://kuma.example/status/demo", () =>
    Promise.reject(new Error("offline")),
  );
  assert.equal(await failing.current(), null);
});

test("resource statuses map cards to monitors and skip unmonitored ones", () => {
  const page2 = {
    publicGroupList: [
      {
        monitorList: [
          { id: 1, name: "Marcus" },
          { id: 2, name: "Marcus-API" },
          { id: 3, name: "NMRKIT-PROD" },
        ],
      },
    ],
  };
  const summary = summarise(page2, {
    heartbeatList: {
      1: [{ status: 1 }],
      2: [{ status: 0 }],
      3: [{ status: 1 }],
    },
    uptimeList: { "3_24": 0.9993 },
  });
  const out = resourceStatuses(summary, [
    { id: 10, name: "MARCUS" },
    { id: 11, name: "NMRKit" },
    { id: 12, name: "Orthonym" },
    { id: 13, name: "MORTAR" },
  ]);
  assert.equal(out[10].state, "down");
  assert.equal(out[11].state, "up");
  assert.equal(out[11].uptime, 0.9993);
  assert.equal(out[12], undefined);
  assert.equal(out[13], undefined);
});

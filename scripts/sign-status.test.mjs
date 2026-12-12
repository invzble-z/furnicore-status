// T047 — ký tệp trạng thái bằng khóa trạng thái (research R6). Chạy: `node --test license-status/scripts/`.
// Kiểm bằng chính mã verify của máy chủ (cùng định dạng với app Rust — test vector R16).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildStatus, nextState, signStatus, MAX_HOURS } from "./sign-status.mjs";
import { b64urlDecode } from "../../license-server/src/core/b64.ts";
import {
  openEnvelope,
  RES_CONTEXT,
  STATUS_CONTEXT,
} from "../../license-server/src/core/envelope.ts";

const keys = JSON.parse(
  readFileSync(
    new URL("../../license-server/test-vectors/keys.test.json", import.meta.url),
    "utf8",
  ),
);
const NOW = Date.UTC(2026, 10, 23, 3, 0);
const H = 3_600_000;

test("buildStatus: hiệu lực theo giờ, tối đa 168 giờ (7 ngày)", () => {
  assert.equal(MAX_HOURS, 168);
  assert.deepEqual(buildStatus({ incident: true, message: "Bảo trì", hours: 24, now: NOW }), {
    v: 1,
    incident: true,
    message: "Bảo trì",
    issued_at: NOW,
    valid_until: NOW + 24 * H,
  });
  assert.throws(() => buildStatus({ incident: true, message: "", hours: 169, now: NOW }));
  assert.throws(() => buildStatus({ incident: true, message: "", hours: 0, now: NOW }));
});

test("signStatus: phong bì FC-STATUS-v1 kiểm được bằng khóa trạng thái, không bằng khóa / ngữ cảnh khác", async () => {
  const payload = buildStatus({
    incident: true,
    message: "Máy chủ đang bảo trì",
    hours: 6,
    now: NOW,
  });
  const env = signStatus(payload, keys.status.seed);
  assert.deepEqual(
    await openEnvelope(env, STATUS_CONTEXT, b64urlDecode(keys.status.public)),
    payload,
  );
  assert.equal(await openEnvelope(env, RES_CONTEXT, b64urlDecode(keys.status.public)), null);
  assert.equal(await openEnvelope(env, STATUS_CONTEXT, b64urlDecode(keys.license.public)), null);
});

test("nextState: lỗi health 2 lần liên tiếp mới bật; khỏe lại thì tắt", () => {
  let s = { failures: 0, incident: false };
  s = nextState(s, false);
  assert.deepEqual(s, { failures: 1, incident: false });
  s = nextState(s, false);
  assert.deepEqual(s, { failures: 2, incident: true });
  s = nextState(s, false);
  assert.deepEqual(s, { failures: 3, incident: true });
  s = nextState(s, true);
  assert.deepEqual(s, { failures: 0, incident: false });
  assert.deepEqual(nextState({ failures: 1, incident: false }, true), {
    failures: 0,
    incident: false,
  });
});

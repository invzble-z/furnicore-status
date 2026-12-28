// Ký `status.json` của kênh dự phòng bằng KHÓA TRẠNG THÁI (research R6; KHÁC khóa bản quyền). Chỉ dùng thư viện
// có sẵn của Node (repo furnicore-status không cài gói). Phong bì `{p, s}`, chữ ký Ed25519 trên "FC-STATUS-v1" ‖ p.
//
//   STATUS_SIGNING_KEY=<hạt giống base64url> node scripts/sign-status.mjs schedule --health <url> [--state state.json]
//   STATUS_SIGNING_KEY=... node scripts/sign-status.mjs dispatch --incident true --message "…" --hours 24
//
// Ghi `status.json` (và `state.json` — số lần health lỗi liên tiếp) ở thư mục hiện tại.
import { createPrivateKey, sign } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const CONTEXT = "FC-STATUS-v1";
/** Hiệu lực tối đa của một thông báo (app cũng từ chối > 7 ngày). */
export const MAX_HOURS = 168;
/** Tự bật khi health lỗi chừng này lần liên tiếp. */
export const FAILURES_TO_INCIDENT = 2;
/** Hiệu lực mỗi lần lịch tự ký. */
const SCHEDULE_HOURS = 24;
/**
 * Máy chủ khỏe: còn từ chừng này giờ trở xuống thì ký lại. GitHub hay chạy lịch trễ (12/2026: 4–8 giờ một lần dù đặt
 * 10 phút), nên phải chừa đủ rộng để tệp không hết hạn giữa hai lần chạy.
 */
export const RENEW_BELOW_HOURS = 12;
const HOUR = 3_600_000;

export function buildStatus({ incident, message, hours, now }) {
  if (!Number.isInteger(hours) || hours < 1 || hours > MAX_HOURS) {
    throw new Error(`hours phải trong 1..${MAX_HOURS}`);
  }
  return {
    v: 1,
    incident: Boolean(incident),
    message: String(message ?? ""),
    issued_at: now,
    valid_until: now + hours * HOUR,
  };
}

const b64url = (buf) => Buffer.from(buf).toString("base64url");

/** Hạt giống 32 byte (base64url) → khóa riêng Ed25519 (PKCS#8 DER). */
function privateKey(seedB64) {
  const seed = Buffer.from(seedB64.trim(), "base64url");
  if (seed.length !== 32) throw new Error("STATUS_SIGNING_KEY phải là 32 byte");
  const prefix = Buffer.from("302e020100300506032b657004220420", "hex");
  return createPrivateKey({ key: Buffer.concat([prefix, seed]), format: "der", type: "pkcs8" });
}

export function signStatus(payload, seedB64) {
  const p = Buffer.from(JSON.stringify(payload), "utf8");
  const sig = sign(null, Buffer.concat([Buffer.from(CONTEXT), p]), privateKey(seedB64));
  return { p: b64url(p), s: b64url(sig) };
}

/** Logic thuần: health lỗi 2 lần liên tiếp → bật; khỏe lại → tắt. */
export function nextState(prev, healthOk) {
  if (healthOk) return { failures: 0, incident: false };
  const failures = (prev?.failures ?? 0) + 1;
  return { failures, incident: Boolean(prev?.incident) || failures >= FAILURES_TO_INCIDENT };
}

/** Nội dung `status.json` đang có; tệp mẫu chưa ký hoặc hỏng → null. Không kiểm chữ ký: chỉ để biết khi nào ký lại. */
export function readPayload(text) {
  try {
    const payload = JSON.parse(Buffer.from(JSON.parse(text).p, "base64url").toString("utf8"));
    return Number.isFinite(payload?.valid_until) ? payload : null;
  } catch {
    return null;
  }
}

/** Logic thuần của một lần chạy theo lịch: trạng thái mới + nội dung cần ký (null = giữ tệp đang có). */
export function planSchedule({ prev, current, healthy, now }) {
  const state = nextState(prev, healthy);
  const sign = (incident, message) => ({
    state,
    payload: buildStatus({ incident, message, hours: SCHEDULE_HOURS, now }),
  });
  if (state.incident) return sign(true, "Máy chủ bản quyền đang bảo trì");
  if (prev?.incident) return sign(false, "");
  // Lỗi lần đầu, chưa đủ để báo sự cố: không ký thêm lời "bình thường".
  if (!healthy) return { state, payload: null };
  const left = (current?.valid_until ?? 0) - now;
  // Sự cố bật tay (lịch không biết): giữ đến hết hiệu lực người bán đã chọn.
  const keep = current?.incident ? left > 0 : left > RENEW_BELOW_HOURS * HOUR;
  return keep ? { state, payload: null } : sign(false, "");
}

function arg(args, name, fallback) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
}

async function healthOk(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    return res.ok;
  } catch {
    return false;
  }
}

async function main(argv) {
  const [mode, ...args] = argv;
  const seed = process.env.STATUS_SIGNING_KEY;
  if (!seed) throw new Error("thiếu biến môi trường STATUS_SIGNING_KEY");
  const now = Date.now();
  let payload;
  if (mode === "dispatch") {
    payload = buildStatus({
      incident: arg(args, "incident", "true") === "true",
      message: arg(args, "message", "Máy chủ bản quyền đang bảo trì"),
      hours: Number(arg(args, "hours", "24")),
      now,
    });
  } else if (mode === "schedule") {
    const stateFile = arg(args, "state", "state.json");
    const prev = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : null;
    const current = existsSync("status.json")
      ? readPayload(readFileSync("status.json", "utf8"))
      : null;
    const plan = planSchedule({
      prev,
      current,
      healthy: await healthOk(arg(args, "health")),
      now,
    });
    writeFileSync(stateFile, JSON.stringify(plan.state) + "\n");
    if (!plan.payload) return;
    payload = plan.payload;
  } else {
    throw new Error("dùng: sign-status.mjs schedule|dispatch …");
  }
  writeFileSync("status.json", JSON.stringify(signStatus(payload, seed)) + "\n");
  console.log(
    `status.json: incident=${payload.incident}, hết hiệu lực ${new Date(payload.valid_until).toISOString()}`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

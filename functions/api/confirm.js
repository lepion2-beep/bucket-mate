/**
 * 버킷메이트 결제 승인 API (Cloudflare Pages Functions)
 * 경로: /api/confirm  ←  functions/api/confirm.js
 *
 * 환경변수 (Cloudflare Pages → Settings → Environment variables)
 *  TOSS_SECRET_KEY = test_sk_... / live_sk_...
 */

const PLAN_PRICES = { light: 9900, standard: 29000, concierge: 149000 };

const json = (status, obj) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });

export async function onRequestPost(context) {
  const { request, env } = context;
  let body = {};
  try { body = await request.json(); } catch (e) { body = {}; }

  const paymentKey = String(body.paymentKey || "");
  const orderId = String(body.orderId || "");
  const amount = Number(body.amount || 0);
  const planId = String(body.planId || "");

  if (!paymentKey || !orderId || !amount) {
    return json(400, { code: "MISSING_PARAM", message: "paymentKey, orderId, amount가 필요합니다." });
  }
  if (planId && PLAN_PRICES[planId] && PLAN_PRICES[planId] !== amount) {
    return json(400, { code: "AMOUNT_MISMATCH", message: "결제 금액이 상품 가격과 다릅니다." });
  }

  const secretKey = env.TOSS_SECRET_KEY;
  if (!secretKey) {
    return json(503, { code: "NO_SECRET_KEY", message: "TOSS_SECRET_KEY가 설정되지 않았습니다." });
  }

  const auth = "Basic " + btoa(secretKey + ":");
  const base = "https://api.tosspayments.com";

  const call = async (path, init) => {
    const r = await fetch(base + path, init);
    let data = {};
    try { data = await r.json(); } catch (e) { data = {}; }
    return { ok: r.ok, status: r.status, data };
  };

  const confirm = await call("/v1/payments/confirm", {
    method: "POST",
    headers: { Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify({ paymentKey, orderId, amount })
  });

  if (!confirm.ok && confirm.data && confirm.data.code === "ALREADY_PROCESSED_PAYMENT") {
    const found = await call("/v1/payments/" + encodeURIComponent(paymentKey), {
      method: "GET",
      headers: { Authorization: auth }
    });
    if (found.ok) {
      return json(200, {
        ok: true,
        alreadyProcessed: true,
        orderId: found.data.orderId,
        totalAmount: found.data.totalAmount,
        method: found.data.method,
        approvedAt: found.data.approvedAt
      });
    }
  }

  if (!confirm.ok) {
    return json(confirm.status || 400, {
      code: (confirm.data && confirm.data.code) || "CONFIRM_FAILED",
      message: (confirm.data && confirm.data.message) || "결제 승인에 실패했습니다."
    });
  }

  return json(200, {
    ok: true,
    orderId: confirm.data.orderId,
    totalAmount: confirm.data.totalAmount,
    method: confirm.data.method,
    status: confirm.data.status,
    approvedAt: confirm.data.approvedAt
  });
}

export async function onRequestGet() {
  return json(405, { code: "METHOD_NOT_ALLOWED", message: "POST로 호출해 주세요." });
}

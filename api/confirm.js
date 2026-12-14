/**
 * 버킷메이트 결제 승인 API (Vercel Serverless, Node 런타임 / CommonJS)
 *
 * 역할
 *  1) 브라우저가 토스페이먼츠 결제창에서 돌아온 뒤 paymentKey·orderId·amount를 보냅니다.
 *  2) 서버가 시크릿 키로 토스페이먼츠 승인 API를 호출합니다. (시크릿 키는 브라우저에 절대 노출하지 않습니다)
 *  3) 서버가 상품 가격표로 금액을 다시 계산해 위·변조를 막습니다.
 *
 * 환경변수 (Vercel → Settings → Environment Variables)
 *  TOSS_SECRET_KEY = test_sk_...   (테스트)  /  live_sk_...  (실결제)
 *  ALLOWED_ORIGIN  = https://내도메인 (선택, CORS 허용 origin)
 */

const PLAN_PRICES = { light: 9900, standard: 29000, concierge: 149000 };

function safeParse(raw) {
  try { return JSON.parse(raw || "{}"); } catch (e) { return {}; }
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const origin = process.env.ALLOWED_ORIGIN;
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    return res.status(405).json({ code: "METHOD_NOT_ALLOWED", message: "POST만 허용됩니다." });
  }

  const body = typeof req.body === "string" ? safeParse(req.body) : (req.body || {});
  const paymentKey = String(body.paymentKey || "");
  const orderId = String(body.orderId || "");
  const amount = Number(body.amount || 0);
  const planId = String(body.planId || "");

  if (!paymentKey || !orderId || !amount) {
    return res.status(400).json({ code: "MISSING_PARAM", message: "paymentKey, orderId, amount가 필요합니다." });
  }
  // 서버 기준 가격 검증 — 클라이언트가 보낸 금액을 그대로 믿지 않습니다.
  if (planId && PLAN_PRICES[planId] && PLAN_PRICES[planId] !== amount) {
    return res.status(400).json({
      code: "AMOUNT_MISMATCH",
      message: "결제 금액이 상품 가격과 다릅니다. 결제를 중단했습니다."
    });
  }

  const secretKey = process.env.TOSS_SECRET_KEY;
  if (!secretKey) {
    return res.status(503).json({
      code: "NO_SECRET_KEY",
      message: "서버에 TOSS_SECRET_KEY가 설정되지 않았습니다. 모의 결제 모드로만 동작합니다."
    });
  }

  const auth = "Basic " + Buffer.from(secretKey + ":").toString("base64");
  const tossBase = "https://api.tosspayments.com";

  async function call(path, init) {
    const r = await fetch(tossBase + path, init);
    let data = {};
    try { data = await r.json(); } catch (e) { data = {}; }
    return { ok: r.ok, status: r.status, data };
  }

  // 1) 승인 요청
  const confirm = await call("/v1/payments/confirm", {
    method: "POST",
    headers: { Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify({ paymentKey, orderId, amount })
  });

  // 2) 이미 승인된 주문이면 상태를 조회해서 그대로 돌려줍니다(중복 승인 방지)
  if (!confirm.ok && confirm.data && confirm.data.code === "ALREADY_PROCESSED_PAYMENT") {
    const found = await call("/v1/payments/" + encodeURIComponent(paymentKey), {
      method: "GET",
      headers: { Authorization: auth }
    });
    if (found.ok) {
      return res.status(200).json({
        ok: true,
        alreadyProcessed: true,
        orderId: found.data.orderId,
        totalAmount: found.data.totalAmount,
        method: found.data.method,
        status: found.data.status,
        approvedAt: found.data.approvedAt
      });
    }
  }

  if (!confirm.ok) {
    return res.status(confirm.status || 400).json({
      code: (confirm.data && confirm.data.code) || "CONFIRM_FAILED",
      message: (confirm.data && confirm.data.message) || "결제 승인에 실패했습니다."
    });
  }

  return res.status(200).json({
    ok: true,
    orderId: confirm.data.orderId,
    totalAmount: confirm.data.totalAmount,
    method: confirm.data.method,
    status: confirm.data.status,
    approvedAt: confirm.data.approvedAt
  });
};

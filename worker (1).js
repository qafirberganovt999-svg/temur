// Cloudflare Worker. KV binding: DB
// Secrets: BOT_TOKEN, PROVIDER_TOKEN, WEBHOOK_SECRET, ANTHROPIC_API_KEY,
//   OPENAI_API_KEY, DEEPSEEK_API_KEY, GEMINI_API_KEY, XAI_API_KEY
// Variables: ALLOWED_ORIGIN, OPENAI_MODEL, DEEPSEEK_MODEL, GEMINI_MODEL, XAI_MODEL, ASTRA_MODEL

const PLANS = {
  one:   { title: "1 ta urinish", price: 5000,   credits: 1 },
  day:   { title: "1 kun",        price: 15000,  days: 1 },
  week:  { title: "1 hafta",      price: 60000,  days: 7 },
  month: { title: "1 oy",         price: 180000, days: 30 },
};

const SYSTEM = "Sen video ssenariy yozuvchisan. O‘zbek tilida qisqa sahnalar, ovoz matni va har sahna uchun inglizcha video prompt yoz.";

const enc = new TextEncoder();

async function hmac(key, text) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(text)));
}

// Telegram foydalanuvchisini tekshirish
async function verify(initData, token) {
  const p = new URLSearchParams(initData);
  const hash = p.get("hash");
  p.delete("hash");
  const check = [...p].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = await hmac(enc.encode("WebAppData"), token);
  const hex = [...await hmac(secret, check)].map(b => b.toString(16).padStart(2, "0")).join("");
  if (hex !== hash || Date.now() / 1000 - Number(p.get("auth_date")) > 86400) return null;
  return JSON.parse(p.get("user"));
}

async function tg(env, method, body) {
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const d = await r.json();
  if (!d.ok) throw new Error(d.description);
  return d.result;
}

const getUser = async (env, id) =>
  (await env.DB.get(`user:${id}`, "json")) || { until: 0, credits: 0 };

async function post(url, headers, body) {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    console.log(await r.text());
    throw new Error("Model javob bermadi, qayta urinib ko‘ring");
  }
  return r.json();
}

async function ask(env, model, prompt) {
  if (model === "claude") {
    const d = await post("https://api.anthropic.com/v1/messages",
      { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
      { model: "claude-sonnet-5-6", max_tokens: 4000, system: SYSTEM,
        messages: [{ role: "user", content: prompt }] });
    return d.content.filter(c => c.type === "text").map(c => c.text).join("\n");
  }
  const list = {
    chatgpt:  ["https://api.openai.com/v1/chat/completions", env.OPENAI_API_KEY, env.OPENAI_MODEL],
    astra:    ["https://api.openai.com/v1/chat/completions", env.OPENAI_API_KEY, env.ASTRA_MODEL],
    deepseek: ["https://api.deepseek.com/chat/completions", env.DEEPSEEK_API_KEY, env.DEEPSEEK_MODEL],
    gemini:   ["https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", env.GEMINI_API_KEY, env.GEMINI_MODEL],
    grok:     ["https://api.x.ai/v1/chat/completions", env.XAI_API_KEY, env.XAI_MODEL],
  };
  const [url, key, name] = list[model] || [];
  if (!key || !name) throw new Error("Bu model hali ulanmagan");
  const d = await post(url, { Authorization: `Bearer ${key}` },
    { model: name, messages: [{ role: "system", content: SYSTEM }, { role: "user", content: prompt }] });
  return d.choices[0].message.content;
}

async function webhook(req, env) {
  if (req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.WEBHOOK_SECRET)
    return new Response("no", { status: 403 });
  const u = await req.json();

  const q = u.pre_checkout_query;
  if (q) {
    const [id, uid] = q.invoice_payload.split(":");
    const ok = PLANS[id] && uid === String(q.from.id) && q.total_amount === PLANS[id].price * 100;
    await tg(env, "answerPreCheckoutQuery",
      { pre_checkout_query_id: q.id, ok: !!ok, ...(ok ? {} : { error_message: "Tarif o‘zgargan, qayta urinib ko‘ring" }) });
  }

  const paid = u.message?.successful_payment;
  if (paid) {
    const chargeKey = `charge:${paid.telegram_payment_charge_id}`;
    if (!(await env.DB.get(chargeKey))) {
      const [id] = paid.invoice_payload.split(":");
      const p = PLANS[id];
      const uid = u.message.from.id;
      const me = await getUser(env, uid);
      if (p.credits) me.credits += p.credits;
      else me.until = Math.max(me.until, Date.now()) + p.days * 86400000;
      await env.DB.put(`user:${uid}`, JSON.stringify(me));
      await env.DB.put(chargeKey, "1");
    }
  }
  return new Response("ok");
}

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    if (path === "/webhook") return webhook(req, env);

    const cors = {
      "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN,
      "Access-Control-Allow-Headers": "Content-Type",
    };
    const json = (d, status = 200) => Response.json(d, { status, headers: cors });
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    if (req.method !== "POST") return json({ error: "Not found" }, 404);

    try {
      const body = await req.json();
      const user = await verify(body.initData || "", env.BOT_TOKEN);
      if (!user) return json({ error: "Ilovani Telegram ichidan qayta oching" }, 401);
      const me = await getUser(env, user.id);

      if (path === "/me") return json({ ...me, plans: PLANS });

      if (path === "/invoice") {
        const p = PLANS[body.plan];
        if (!p) return json({ error: "Tarif topilmadi" }, 400);
        const link = await tg(env, "createInvoiceLink", {
          title: p.title,
          description: "Video studiyaga kirish",
          payload: `${body.plan}:${user.id}`,
          provider_token: env.PROVIDER_TOKEN,
          currency: "UZS",
          prices: [{ label: p.title, amount: p.price * 100 }],
        });
        return json({ link });
      }

      if (path === "/generate") {
        const sub = me.until > Date.now();
        if (!sub && me.credits < 1) return json({ error: "Avval tarif sotib oling" }, 402);
        const prompt = String(body.prompt || "").slice(0, 2000);
        if (!prompt) return json({ error: "Matn bo‘sh" }, 400);
        const text = await ask(env, body.model, prompt);
        const fresh = await getUser(env, user.id);
        if (!sub) {
          fresh.credits = Math.max(0, fresh.credits - 1);
          await env.DB.put(`user:${user.id}`, JSON.stringify(fresh));
        }
        return json({ text, me: fresh });
      }
      return json({ error: "Not found" }, 404);
    } catch (e) {
      console.log(e.message);
      return json({ error: e.message }, 500);
    }
  },
};

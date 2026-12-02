import webPush from "npm:web-push@3.6.7";

const site = "https://brunnomarq.github.io";
const subject = site + "/vyron-2.0/";
const project = Deno.env.get("SUPABASE_URL") ?? "";
const apiKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const publicKey = Deno.env.get("VYRON_VAPID_PUBLIC") ?? "";
const privateKey = Deno.env.get("VYRON_VAPID_PRIVATE") ?? "";
const cronSecret = Deno.env.get("VYRON_CRON_SECRET") ?? "";

const cors = {
  "Access-Control-Allow-Origin": site,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Cache-Control": "no-store",
  "Vary": "Origin",
};

type Device = { id: string; endpoint: string; p256dh: string; auth_key: string; local_day?: string };

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: cors });
}

function trustedEndpoint(value: string) {
  const endpoint = new URL(value);
  const host = endpoint.hostname;
  return endpoint.protocol === "https:" && !endpoint.username && !endpoint.password && !endpoint.port && !endpoint.hash &&
    (["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com", "notify.windows.com"].includes(host) ||
      host.endsWith(".notify.windows.com") || host.endsWith(".push.apple.com"));
}

function sameSecret(provided: string) {
  if (cronSecret.length < 32 || provided.length !== cronSecret.length) return false;
  let difference = 0;
  for (let i = 0; i < cronSecret.length; i++) difference |= provided.charCodeAt(i) ^ cronSecret.charCodeAt(i);
  return difference === 0;
}

async function database(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  headers.set("Authorization", "Bearer " + serviceKey);
  headers.set("apikey", serviceKey);
  if (options.body) headers.set("Content-Type", "application/json");
  const response = await fetch(project + "/rest/v1/" + path, { ...options, headers });
  if (!response.ok) throw new Error("A operação no banco de dados falhou.");
  return response;
}

async function owner(authorization: string) {
  if (!/^Bearer [^\s]+$/.test(authorization)) return null;
  const response = await fetch(project + "/auth/v1/user", {
    headers: { authorization, apikey: apiKey },
  });
  if (!response.ok) return null;
  const user = await response.json();
  return typeof user.id === "string" ? user.id : null;
}

function devicePath(id: string) {
  return "vyron_push_subscriptions?id=eq." + encodeURIComponent(id);
}

async function send(device: Device, test: boolean) {
  if (!trustedEndpoint(device.endpoint)) return "expired";
  const request = webPush.generateRequestDetails(
    { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth_key } },
    JSON.stringify({
      title: "VYRON",
      body: test ? "As notificações do VYRON estão funcionando neste dispositivo." : "Hora de conferir seu planejamento no VYRON.",
      tag: test ? "vyron-test" : "vyron-daily",
    }),
    { TTL: test ? 60 : 3600, urgency: test ? "high" : "normal", vapidDetails: { subject, publicKey, privateKey } },
  );
  const response = await fetch(device.endpoint, {
    method: "POST",
    headers: request.headers,
    body: new Uint8Array(request.body),
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (response.status === 404 || response.status === 410) return "expired";
  if (!response.ok) throw new Error("O serviço do dispositivo recusou o envio.");
  return "sent";
}

async function dispatch() {
  const claimed = await database("rpc/vyron_push_claim_due", { method: "POST", body: "{}" });
  const devices: Device[] = await claimed.json();
  const counts = { sent: 0, expired: 0, failed: 0 };
  for (let i = 0; i < devices.length; i += 10) {
    await Promise.all(devices.slice(i, i + 10).map(async device => {
      try {
        const outcome = await send(device, false);
        if (outcome === "expired") await database(devicePath(device.id), { method: "DELETE" });
        else await database(devicePath(device.id), { method: "PATCH", body: JSON.stringify({ last_sent_on: device.local_day }) });
        counts[outcome]++;
      } catch {
        counts.failed++;
      }
    }));
  }
  return json(counts);
}

Deno.serve(async request => {
  const origin = request.headers.get("origin");
  if (origin && origin !== site) return json({ error: "Origem não permitida." }, 403);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
  if (!project || !serviceKey || !publicKey || !privateKey) return json({ error: "Notificações temporariamente indisponíveis." }, 503);
  try {
    const { action, device_id } = await request.json();
    if (action === "dispatch") {
      if (!sameSecret(request.headers.get("x-vyron-cron-secret") ?? "")) return json({ error: "Acesso negado." }, 403);
      return await dispatch();
    }
    if (action !== "test" || typeof device_id !== "string" ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(device_id)) {
      return json({ error: "Solicitação inválida." }, 400);
    }

    const userId = await owner(request.headers.get("authorization") ?? "");
    if (!userId) return json({ error: "Entre no VYRON para enviar o teste." }, 401);
    const cutoff = new Date(Date.now() - 45_000).toISOString();
    const query = new URLSearchParams({
      id: "eq." + device_id, user_id: "eq." + userId,
      or: "(last_test_at.is.null,last_test_at.lt." + cutoff + ")",
      select: "id,endpoint,p256dh,auth_key",
    });
    const response = await database("vyron_push_subscriptions?" + query, {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ last_test_at: new Date().toISOString() }),
    });
    const [device]: Device[] = await response.json();
    if (!device) return json({ error: "Confira se os lembretes estão ativos e aguarde 45 segundos entre testes." }, 429);
    if (await send(device, true) === "expired") {
      await database(devicePath(device.id), { method: "DELETE" });
      return json({ error: "Inscrição expirada. Ative os lembretes novamente." }, 410);
    }
    return json({ sent: true });
  } catch {
    return json({ error: "Não foi possível enviar a notificação agora." }, 502);
  }
});

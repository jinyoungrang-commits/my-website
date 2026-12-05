import { timingSafeEqual } from "node:crypto";

const root = Deno.env.get("SUPABASE_URL");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const retentionToken = Deno.env.get("DAGACHI_RETENTION_TOKEN");
const bucket = "dagachi-activity-files";

async function serviceRequest(path, method = "GET", body) {
  const response = await fetch(new URL(path, root), {
    method,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Storage or database response: ${response.status}`);
  const content = await response.text();
  return content ? JSON.parse(content) : null;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const supplied = request.headers.get("x-dagachi-retention-token") || "";
  if (!retentionToken || !/^[a-f0-9]{64}$/.test(supplied) ||
      !timingSafeEqual(new TextEncoder().encode(supplied), new TextEncoder().encode(retentionToken)))
    return new Response(null, { status: 401 });
  try {
    const expired = await serviceRequest("/rest/v1/rpc/dagachi_expire_team_records", "POST", {});
    const queue = await serviceRequest("/rest/v1/dagachi_retention_queue?select=team_id&order=queued_at.asc&limit=10");
    let cleaned = 0;
    let failed = 0;
    for (const { team_id: teamId } of queue) {
      try {
        if (!/^[a-f0-9]{20}$/.test(teamId)) throw new Error("Invalid team identifier");
        const files = await serviceRequest(`/storage/v1/object/list/${bucket}`, "POST", { prefix: teamId, limit: 100 });
        if (files.length) {
          await serviceRequest(`/storage/v1/object/${bucket}`, "DELETE", {
            prefixes: files.map(({ name }) => `${teamId}/${name}`),
          });
        }
        if (files.length < 100) {
          const remaining = await serviceRequest(`/storage/v1/object/list/${bucket}`, "POST", { prefix: teamId, limit: 1 });
          if (remaining.length === 0) {
            await serviceRequest(`/rest/v1/dagachi_retention_queue?team_id=eq.${teamId}`, "DELETE");
            cleaned++;
          }
        }
      } catch (error) {
        failed++;
        console.error("Dagachi retention attachment cleanup will retry", error.message);
      }
    }
    return Response.json({ expired, cleaned, failed }, { status: failed ? 503 : 200 });
  } catch (error) {
    console.error("Dagachi retention run failed", error.message);
    return Response.json({ error: "Retention did not finish." }, { status: 503 });
  }
});

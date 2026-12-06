import { createApi, fail } from "../../../shared/team-api.mjs";
import { teamNews, unreadTopics } from "../../../shared/team-news.mjs";
import nodemailer from "npm:nodemailer@10.6.3";

const root = Deno.env.get("SUPABASE_URL");
const adminKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
const siteOrigins = new Set([
  "https://dagachi-campus.constanttortoise.chatgpt.site",
  "https://my-website-21z.pages.dev",
]);
const inquiryMailbox = "dagachi0710@gmail.com";
const inquiryTableUrl = "https://supabase.com/dashboard/project/vjchpaepbxwbzhygddna/editor/17682";
const inquiryPassword = Deno.env.get("DAGACHI_INQUIRY_SMTP_PASSWORD")?.replace(/\s/g, "");
const inquiryTransport = inquiryPassword ? nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 465,
  secure: true,
  auth: { user: inquiryMailbox, pass: inquiryPassword },
  connectionTimeout: 8000,
  greetingTimeout: 8000,
  socketTimeout: 12000,
  disableFileAccess: true,
  disableUrlAccess: true,
}) : null;
const attachmentBucket = "dagachi-activity-files";
const maxAttachmentSize = 5 * 1024 * 1024;
const randomHex = (size) => Array.from(crypto.getRandomValues(new Uint8Array(size)),
  (byte) => byte.toString(16).padStart(2, "0")).join("");
const hashToken = async (token) => Array.from(
  new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))),
  (byte) => byte.toString(16).padStart(2, "0"),
).join("");
const concurrent = () => fail("다른 팀원이 방금 업데이트했어요. 잠시 후 다시 시도해 주세요.", 409);

function checkPassword(password) {
  if (typeof password !== "string" || password.length < 8 || new TextEncoder().encode(password).length > 72)
    fail("비밀번호를 8자 이상 입력해 주세요. 한글이나 특수문자를 많이 사용했다면 길이를 줄여 주세요.");
}

function adminUser(accountId, updates) {
  return fetch(new URL(`/auth/v1/admin/users/${accountId}`, root), {
    method: updates ? "PUT" : "GET",
    headers: { apikey: adminKey, Authorization: `Bearer ${adminKey}`, "Content-Type": "application/json" },
    body: updates ? JSON.stringify(updates) : undefined,
  });
}

async function registerAccount(user, input) {
  if (!user.is_anonymous || user.app_metadata?.dagachi_username)
    fail("이미 가입한 계정이에요. 로그인해 주세요.", 409);
  const username = typeof input.username === "string" ? input.username.trim().toLowerCase() : "";
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const password = input.password;
  if (!/^[a-z][a-z0-9_-]{3,23}$/.test(username))
    fail("아이디는 영문자로 시작하고 영문, 숫자, 밑줄, 하이픈으로 4~24자를 입력해 주세요.");
  if (!name || name.length > 40) fail("이름을 1~40자로 입력해 주세요.");
  if (input.consent !== true) fail("이용 조건과 개인정보 수집·이용에 동의해 주세요.");
  checkPassword(password);
  const result = await adminUser(user.id, {
      email: `${username}@accounts.dagachi.example`,
      email_confirm: true,
      password,
      user_metadata: { name },
      app_metadata: { dagachi_username: username },
  });
  if (!result.ok) {
    const problem = await result.json().catch(() => ({}));
    if (result.status === 409 || ["email_exists", "user_already_exists"].includes(problem.error_code))
      fail("이미 사용 중인 아이디예요.", 409);
    console.error("Dagachi account registration failed", result.status, problem.error_code);
    fail("회원가입을 완료하지 못했어요. 잠시 후 다시 시도해 주세요.", 502);
  }
  return {};
}

function storedObject(path, options = {}) {
  return fetch(new URL(`/storage/v1/object/${path}`, root), {
    ...options,
    headers: { apikey: adminKey, Authorization: `Bearer ${adminKey}`, ...options.headers },
  });
}

async function readAttachmentForm(req) {
  if (!req.body) fail("파일을 선택해 주세요.");
  const reader = req.body.getReader();
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxAttachmentSize + 65536) {
        await reader.cancel();
        fail("첨부파일은 5MB까지 올릴 수 있어요.", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return await new Response(new Blob(chunks), { headers: {
      "Content-Type": req.headers.get("content-type"),
    } }).formData();
  } catch {
    fail("첨부파일을 읽을 수 없어요. 다시 선택해 주세요.");
  }
}

async function rest(table, query = {}, method = "GET", data, prefer = "return=representation") {
  const url = new URL(`/rest/v1/${table}`, root);
  url.search = new URLSearchParams(query);
  const result = await fetch(url, {
    method,
    headers: {
      apikey: adminKey,
      Authorization: `Bearer ${adminKey}`,
      "Content-Type": "application/json",
      Prefer: prefer,
    },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
  if (!result.ok) {
    if (table === "dagachi_recovery_emails" && result.status === 409)
      fail("다른 계정에 연결된 이메일이에요. 다른 주소를 사용해 주세요.", 409);
    console.error("Dagachi data request failed", table, result.status);
    fail("기록을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.", 502);
  }
  return result.json();
}

async function accountRecovery(action, input, user) {
  const link = action === "email" || action.startsWith("link-");
  const purpose = link ? "link" : "reset";
  if (link && !user?.app_metadata?.dagachi_username && (!user || user.is_anonymous))
    fail("회원 계정으로 로그인해 주세요.", 401);
  if (action === "email") {
    const [record] = await rest("dagachi_recovery_emails", { account_id: `eq.${user.id}`, select: "email" });
    return { email: record?.email ?? "" };
  }
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email) ||
      email.endsWith("@accounts.dagachi.example"))
    fail("사용할 수 있는 이메일 주소를 입력해 주세요.");
  const [record] = await rest("dagachi_recovery_emails", { email: `eq.${email}`, select: "account_id" });
  const accountId = link ? user.id : record?.account_id;
  if (action.endsWith("-start")) {
    if (!inquiryTransport) fail("메일 발송을 준비 중이에요. 잠시 후 다시 시도해 주세요.", 503);
    if (link && record && record.account_id !== accountId)
      fail("다른 계정에 연결된 이메일이에요. 다른 주소를 사용해 주세요.", 409);
    if (!accountId) return {};
    const code = randomHex(10);
    const issued = await rest("rpc/dagachi_issue_recovery_code", {}, "POST", {
      p_purpose: purpose, p_account: accountId, p_email: email, p_hash: await hashToken(code),
    });
    if (!issued && link) fail("코드를 이미 요청했어요. 받은편지함을 확인하거나 2분 뒤 다시 시도해 주세요.", 429);
    if (issued) EdgeRuntime.waitUntil(sendRecoveryEmail(email, code, link));
    return {};
  }
  const code = typeof input.code === "string" ? input.code.replace(/[\s-]/g, "").toLowerCase() : "";
  if (!accountId || !/^[0-9a-f]{20}$/.test(code))
    fail("인증 코드가 올바르지 않거나 만료됐어요.");
  if (!link && input.password !== undefined) checkPassword(input.password);
  const now = new Date();
  const [consumed] = await rest("dagachi_recovery_codes", {
    purpose: `eq.${purpose}`, account_id: `eq.${accountId}`, email: `eq.${email}`,
    code_hash: `eq.${await hashToken(code)}`, used_at: "is.null",
    issued_at: `gte.${new Date(now.getTime() - 15 * 60 * 1000).toISOString()}`,
  }, "PATCH", { used_at: now.toISOString() });
  if (!consumed) fail("인증 코드가 올바르지 않거나 만료됐어요.");
  if (link) {
    await rest("dagachi_recovery_emails", { on_conflict: "account_id" }, "POST", {
      account_id: accountId, email,
    }, "resolution=merge-duplicates,return=representation");
    return { email };
  }
  const result = await adminUser(accountId, input.password === undefined ? undefined : { password: input.password });
  if (!result.ok) fail("계정을 복구하지 못했어요. 코드를 다시 요청해 주세요.", 502);
  const recovered = await result.json();
  return { identifier: recovered.app_metadata?.dagachi_username || recovered.email };
}

async function sendRecoveryEmail(email, code, link) {
  try {
    await inquiryTransport.sendMail({
      from: { name: "다가치", address: inquiryMailbox },
      to: email,
      subject: link ? "[다가치] 복구용 이메일 인증 코드" : "[다가치] 계정 복구 인증 코드",
      text: `아래 인증 코드를 다가치 화면에 붙여넣어 주세요. 코드는 15분 동안 한 번만 쓸 수 있어요.\n\n${code}\n\n요청하지 않았다면 이 메일을 무시해 주세요.`,
    });
    console.info("Dagachi recovery email accepted by Gmail", link ? "link" : "reset");
  } catch (error) {
    console.error("Dagachi recovery email failed", error.code, error.responseCode);
  }
}

function storage() {
  let revision;
  function capture(row) {
    if (row) revision = row.revision;
    return row;
  }
  return {
    async removeAttachment(path) {
      try {
        const result = await storedObject(attachmentBucket, {
          method: "DELETE", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prefixes: [path] }),
        });
        if (!result.ok) console.error("Dagachi deleted activity attachment cleanup failed", result.status);
      } catch (error) { console.error("Dagachi deleted activity attachment cleanup failed", error.message); }
    },
    async read(id) {
      const row = capture((await rest("dagachi_teams", { id: `eq.${id}`, select: "data,revision" }))[0]);
      if (!row) fail("팀방을 찾을 수 없어요.", 404);
      return row.data;
    },
    async findInvite(code) {
      if (!/^[MP]-[A-F0-9]{16}$/.test(code)) return null;
      const field = code.startsWith("M-") ? "memberCode" : "professorCode";
      return capture((await rest("dagachi_teams", {
        [`data->>${field}`]: `eq.${code}`, select: "data,revision",
      }))[0]);
    },
    async membership(accountId, teamId) {
      return (await rest("dagachi_memberships", {
        account_id: `eq.${accountId}`, team_id: `eq.${teamId}`, select: "member_id,kind,revoked_at",
      }))[0];
    },
    async newsSeen(accountId, teamId) {
      const rows = await rest("dagachi_news_reads", {
        account_id: `eq.${accountId}`, team_id: `eq.${teamId}`, select: "topic,read_through",
      });
      return Object.fromEntries(rows.map(({ topic, read_through }) => [topic, new Date(read_through).toISOString()]));
    },
    async markNewsRead(accountId, teamId, topic, through) {
      await rest("rpc/dagachi_mark_news_read", {}, "POST", {
        p_account: accountId, p_team: teamId, p_topic: topic, p_through: through,
      });
    },
    async rooms(accountId) {
      const [rows, readRows] = await Promise.all([
        rest("dagachi_memberships", {
          account_id: `eq.${accountId}`, revoked_at: "is.null",
          select: "kind,member_id,dagachi_teams!inner(id,name:data->>name,created:data->>createdAt,deadline:data->>deadline,finalizedAt:data->>finalizedAt,tasks:data->tasks,feedback:data->feedback,activities:data->activities,professorRequests:data->professorRequests)",
        }),
        rest("dagachi_news_reads", { account_id: `eq.${accountId}`, select: "team_id,topic,read_through" }),
      ]);
      const seen = new Map();
      for (const { team_id, topic, read_through } of readRows) {
        if (!seen.has(team_id)) seen.set(team_id, {});
        seen.get(team_id)[topic] = new Date(read_through).toISOString();
      }
      return rows.filter(({ kind, dagachi_teams: team }) =>
        kind !== "professor" || team.professorRequests?.[accountId]?.status === "approved")
        .map(({ kind, member_id, dagachi_teams: team }) => ({ ...team, kind, member_id }))
        .sort((a, b) => (b.created || "").localeCompare(a.created || ""))
        .map(({ id, name, kind, deadline, finalizedAt, tasks, feedback, activities, professorRequests, member_id }) => ({
          id, name, kind, deadline, finalizedAt,
          remainingTasks: tasks?.filter((task) => member_id && task.assigneeId === member_id && task.status !== "done").length ?? 0,
          unread: unreadTopics(teamNews({ tasks, feedback, activities, professorRequests }, { kind, member_id }), seen.get(id)),
        }));
    },
    async participate(team, auth, accountId, operation) {
      const saved = await rest("rpc/dagachi_participate", {}, "POST", {
        p_account: accountId, p_team: team, p_revision: revision ?? null,
        p_member: auth.member_id, p_kind: auth.kind, p_action: operation,
      });
      if (!saved) concurrent();
    },
    async leaveTeam(team, accountId) {
      const saved = await rest("rpc/dagachi_leave_team", {}, "POST", {
        p_account: accountId, p_team: team, p_revision: revision,
      });
      if (!saved) concurrent();
    },
    async save(team) {
      const changed = await rest("dagachi_teams", { id: `eq.${team.id}`, revision: `eq.${revision}` },
        "PATCH", { data: team, revision: revision + 1 });
      if (!changed.length) concurrent();
    },
    async recover(accountId, codeHash) {
      const result = await rest("rpc/dagachi_recover_leader", {}, "POST", {
        p_account: accountId, p_hash: codeHash,
      });
      if (!result) fail("복구 코드가 정확한지 확인해 주세요. 이미 이 팀의 팀원이라면 새 브라우저에서 시도해 주세요.", 404);
      return result;
    },
    async removeMember(team, accountId, memberId) {
      const removed = await rest("rpc/dagachi_remove_member", {}, "POST", {
        p_account: accountId, p_team: team, p_revision: revision, p_member: memberId,
      });
      if (!removed) concurrent();
    },
    async submit(id, data, accountId) {
      const accepted = await rest("rpc/dagachi_submit_inquiry", {}, "POST", {
        p_id: id, p_account: accountId, p_data: data,
      });
      if (!accepted) fail("문의가 연속으로 접수됐어요. 잠시 후 다시 시도해 주세요.", 429);
      EdgeRuntime.waitUntil(notifyInquiry(id));
    },
  };
}

async function notifyInquiry(id) {
  let status = inquiryTransport ? "failed" : "not_configured";
  let attempts = 0;
  if (inquiryTransport) {
    const message = {
      from: { name: "다가치", address: inquiryMailbox },
      to: inquiryMailbox,
      subject: "[다가치] 새 문의가 접수됐어요",
      text: `다가치에 새 문의가 접수됐어요. 아래 링크에서 문의 테이블을 열고, 접수 번호와 같은 id의 data 열을 확인해 주세요.\n\n접수 번호: ${id}\n${inquiryTableUrl}`,
      messageId: `<inquiry-${id}@gmail.com>`,
    };
    for (const delay of [0, 1000, 3000]) {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      attempts += 1;
      try {
        await inquiryTransport.sendMail(message);
        console.info("Dagachi inquiry alert accepted by Gmail", id);
        status = "sent";
        break;
      } catch (error) {
        console.error("Dagachi inquiry alert failed", id, attempts, error.code, error.responseCode);
        const transient = (error.responseCode >= 400 && error.responseCode < 500) ||
          (error.command === "CONN" && ["EDNS", "ECONNECTION", "ETIMEDOUT", "ESOCKET"].includes(error.code));
        if (!transient) break;
      }
    }
  }
  try {
    await rest("dagachi_inquiries", { id: `eq.${id}` }, "PATCH", {
      notification_status: status,
      notification_attempts: attempts,
      notification_updated_at: new Date().toISOString(),
    });
  } catch {
    console.error("Dagachi inquiry alert status could not be saved", id, status, attempts);
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const originAllowed = siteOrigins.has(origin);
  const headers = {
    ...(originAllowed ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  try {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^(?:\/functions\/v1)?\/dagachi-api(?=\/)/, "");
    const recovery = /^\/api\/account\/recovery\/(email|link-start|link-confirm|reset-start|reset-confirm)$/.exec(path)?.[1];
    if (!["GET", "POST"].includes(req.method)) fail("지원하지 않는 요청이에요.", 405);
    if (origin && !originAllowed)
      fail("사이트에서 다시 요청해 주세요.", 403);
    if (req.headers.get("apikey") !== anonKey &&
        !Object.values(JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}"))
          .includes(req.headers.get("apikey")))
      fail("사이트에서 다시 요청해 주세요.", 401);
    let uid;
    let user;
    if (path !== "/api/health" && !recovery?.startsWith("reset-")) {
      const authorization = req.headers.get("authorization");
      if (!authorization?.startsWith("Bearer ")) fail("로그인해 주세요.", 401);
      const account = await fetch(new URL("/auth/v1/user", root), {
        headers: { apikey: anonKey, Authorization: authorization },
      });
      if (!account.ok) fail("로그인해 주세요.", 401);
      user = await account.json();
      uid = user.id;
      if (!uid) fail("로그인해 주세요.", 401);
    }
    let input = {};
    const api = createApi(null, { randomHex, hashToken, accountTeams: true, store: storage() });
    const download = /^\/api\/teams\/([a-f0-9]+)\/attachments\/([a-f0-9]+)$/.exec(path);
    if (download && req.method === "GET") {
      const team = await api(req, `/api/teams/${download[1]}`, {}, uid);
      const file = team.finish?.attachmentId === download[2] ? team.finish.attachment :
        team.activities.find((activity) => activity.id === download[2])?.attachment;
      if (!file) fail("첨부파일을 찾을 수 없어요.", 404);
      const result = await storedObject(`authenticated/${attachmentBucket}/${file.path}`);
      if (!result.ok || !result.body) fail("파일을 내려받지 못했어요.", 502);
      return new Response(result.body, { headers: {
        ...headers, "Content-Type": "application/octet-stream",
        "Content-Disposition": "attachment", "X-Content-Type-Options": "nosniff",
      } });
    }
    const upload = /^\/api\/teams\/([a-f0-9]+)\/(activity|finish)$/.exec(path);
    if (upload && req.method === "POST" && req.headers.get("content-type")?.startsWith("multipart/form-data;")) {
      const team = await api({ method: "GET" }, `/api/teams/${upload[1]}`, {}, uid);
      if (team.finalizedAt) fail("마무리를 확정한 팀방의 기록은 수정할 수 없어요.", 409);
      if (team.viewer.kind === "professor") fail("교수님은 열람만 할 수 있어요.", 403);
      if (upload[2] === "finish" && team.viewer.kind !== "leader") fail("팀장만 마무리 내용을 저장할 수 있어요.", 403);
      const form = await readAttachmentForm(req);
      const file = form.get("file");
      if (!(file instanceof File) || !file.size) fail("첨부파일을 선택해 주세요.");
      if (file.size > maxAttachmentSize) fail("첨부파일은 5MB까지 올릴 수 있어요.", 413);
      const name = file.name.replace(/[\u0000-\u001f\u007f]/g, "").trim();
      if (name.length > 180 || !/\.(pdf|docx|pptx|xlsx|png|jpe?g|txt|csv)$/i.test(name))
        fail("PDF, Word, PowerPoint, Excel, 이미지, TXT, CSV 파일을 올려 주세요.");
      const attachment = { path: `${team.id}/${randomHex(16)}`, name, size: file.size };
      const uploaded = await storedObject(`${attachmentBucket}/${attachment.path}`, {
        method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file,
      });
      if (!uploaded.ok) fail("파일을 올리지 못했어요. 잠시 후 다시 시도해 주세요.", 502);
      try {
        const fields = upload[2] === "finish" ? { link: form.get("link"), reflection: form.get("reflection") } : {
          title: form.get("title"), content: form.get("content"), taskId: form.get("taskId"),
          linkedTaskId: form.get("linkedTaskId"), link: form.get("link"),
        };
        const result = await api(req, path, fields, uid, attachment);
        return new Response(JSON.stringify(result), { headers });
      } catch (error) {
        if (error.status >= 400 && error.status < 500) {
          try {
            await storedObject(attachmentBucket, {
              method: "DELETE", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ prefixes: [attachment.path] }),
            });
          } catch { console.error("Attachment cleanup failed"); }
        }
        throw error;
      }
    }
    if (req.method === "POST") {
      if (!req.headers.get("content-type")?.startsWith("application/json"))
        fail("잘못된 요청이에요.", 415);
      const reader = req.body?.getReader();
      const decoder = new TextDecoder();
      let body = "";
      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          body += decoder.decode(value, { stream: true });
          if (body.length > 50000) {
            await reader.cancel();
            fail("입력 내용이 너무 커요.", 413);
          }
        }
        body += decoder.decode();
      }
      try { input = JSON.parse(body); } catch { fail("잘못된 요청이에요."); }
      if (!input || typeof input !== "object" || Array.isArray(input)) fail("잘못된 요청이에요.");
    }
    if (recovery && req.method !== (recovery === "email" ? "GET" : "POST"))
      fail("지원하지 않는 요청이에요.", 405);
    const result = recovery ? await accountRecovery(recovery, input, user)
      : path === "/api/account/register" && req.method === "POST"
      ? await registerAccount(user, input)
      : await api(req, path, input, uid);
    return new Response(JSON.stringify(result), { headers });
  } catch (error) {
    if (!error.status) console.error(error);
    return new Response(JSON.stringify({ error: error.status ? error.message : "요청에 실패했어요." }),
      { status: error.status || 500, headers });
  }
});

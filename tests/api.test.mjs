import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createApi } from "../shared/team-api.mjs";
import { teamNews, unreadTopics } from "../shared/team-news.mjs";
import { completedTaskTime, nextMeetingDate } from "../shared/team-schedule.mjs";
const dataDir = await mkdtemp(path.join(os.tmpdir(), "dagachi-api-"));
const port = Number(process.env.DAGACHI_TEST_PORT || 3109);
test("팀방에서 나가면 접근만 해제하고 활동과 완료한 할 일은 보존한다", async () => {
  const memberships = { member: { kind: "member", member_id: "m" }, leader: { kind: "leader", member_id: "l" } };
  let room = {
    id: "abc", createdAt: "2026-12-01T00:00:00Z",
    members: [{ id: "l", name: "팀장" }, { id: "m", name: "팀원" }],
    tasks: [{ assigneeId: "m", status: "todo" }, { assigneeId: "m", status: "done" }],
    activities: [{ authorId: "m", content: "자료 조사" }], evaluations: [],
  };
  const api = createApi(null, {
    accountTeams: true,
    store: {
      read: async () => structuredClone(room),
      membership: async (account) => memberships[account],
      leaveTeam: async (team, account) => { room = team; delete memberships[account]; },
    },
  });
  const leave = (account) => api({ method: "POST" }, "/api/teams/abc/leave", {}, account);
  await assert.rejects(leave("leader"), { status: 403 });
  assert.deepEqual(await leave("member"), { ok: true });
  await assert.rejects(api({ method: "GET" }, "/api/teams/abc", {}, "member"), { status: 403 });
  assert.deepEqual(room.formerMembers, [{ id: "m", name: "팀원" }]);
  assert.deepEqual(room.tasks.map(({ assigneeId }) => assigneeId), [null, "m"]);
  assert.equal(room.activities[0].authorId, "m");
});
test("완료 기록은 확인할 수 있는 실제 완료 또는 승인 시각만 사용한다", () => {
  const approvedAt = "2026-12-06T15:30:00.000Z";
  assert.equal(completedTaskTime({ status: "done", date: "2026-12-06" }), null);
  assert.equal(completedTaskTime({ status: "doing", completedAt: approvedAt }), null);
  assert.equal(completedTaskTime({ status: "done", review: { status: "changes", reviewedAt: approvedAt } }), null);
  assert.equal(completedTaskTime({ status: "done", review: { status: "approved", reviewedAt: approvedAt } }), approvedAt);
});
test("팀방 소식은 역할과 마지막으로 확인한 항목을 기준으로 표시한다", async () => {
  const first = "2026-12-06T00:00:00.000Z";
  const next = "2026-12-06T01:00:00.000Z";
  const member = { kind: "member", member_id: "me" };
  const team = {
    id: "abc", evaluations: [],
    activities: [{ authorId: "other", createdAt: first }, { authorId: "me", createdAt: next }],
    feedback: [{ createdAt: next }],
    tasks: [{ assigneeId: "other", review: { status: "pending", requestedAt: first } }],
    professorRequests: { approved: { status: "approved" }, awaiting: { status: "pending", createdAt: next } },
  };
  const markCalls = [];
  const api = createApi(null, {
    accountTeams: true,
    store: {
      read: async () => team,
      membership: async (account) => account === "student" ? member : { kind: "professor", member_id: null },
      newsSeen: async () => ({ activity: first }),
      markNewsRead: async (...args) => { markCalls.push(args); },
    },
  });
  const snapshot = await api({ method: "GET" }, "/api/teams/abc", {}, "student");
  assert.equal(snapshot.news.activity, first);
  assert.deepEqual(unreadTopics(snapshot.news, snapshot.newsSeen), ["feedback"]);
  assert.deepEqual(unreadTopics(teamNews(team, { kind: "leader", member_id: "me" }), snapshot.newsSeen), ["feedback", "today", "invite"]);
  const mark = (account, topic, through) => api({ method: "POST" }, "/api/teams/abc/readnews", { topic, through }, account);
  await assert.rejects(mark("student", "activity", next), { status: 400 });
  await assert.rejects(mark("awaiting", "activity", first), { status: 403 });
  await mark("student", "feedback", next);
  assert.deepEqual(markCalls, [["student", "abc", "feedback", next]]);
});
test("마무리 확정, 평가 마감 및 익명 공개에 역할과 시간을 적용한다", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-06T00:00:00Z") });
  const members = ["leader", "member", "other"].map((id) => ({ id, name: id }));
  const previous = { id: "old", targetId: "member", authorId: "other", authorName: "other",
    scores: [1, 1, 1], comment: "기존 평가", createdAt: "2026-12-05T10:00:00.000Z" };
  let room = { id: "abc", createdAt: "2026-12-05T00:00:00Z", deadline: "2026-12-14", members, tasks: [], activities: [],
    evaluations: [previous], professorRequests: { professor: { status: "approved" } } };
  let counter = 0;
  const api = createApi(null, {
    accountTeams: true, randomHex: () => String(++counter),
    store: {
      read: async () => structuredClone(room),
      save: async (team) => { room = team; },
      membership: async (account) => ({
        kind: account === "leader" ? "leader" : account.startsWith("professor") ? "professor" : "member",
        member_id: account,
      }),
    },
  });
  const update = (action, input, account, attachment) => api({ method: "POST" }, `/api/teams/abc/${action}`, input, account, attachment);
  const read = (account) => api({ method: "GET" }, "/api/teams/abc", {}, account);
  const evaluation = { targetId: "member", scores: [4, 5, 4, 3, 5], comment: "기한을 잘 맞췄어요.", privateComment: "교수님용 의견" };
  const self = { scores: [4, 4, 5, 3, 4], comment: "회의를 진행하고 자료를 정리했어요." };
  const schedule = { deadlineAt: "2026-12-06T10:00", releaseAt: "2026-12-06T11:00" };
  await assert.rejects(update("evaluation", evaluation, "leader"), { status: 409 });
  await assert.rejects(update("selfassessment", self, "leader"), { status: 409 });
  await assert.rejects(update("finalize", {}, "member"), { status: 403 });
  const finalized = await update("finalize", {}, "leader");
  assert.equal(finalized.evaluationOpen, true);
  assert.equal(finalized.finish, undefined);
  await assert.rejects(update("profile", { name: "새 이름", department: "경영학과" }, "member"), { status: 409 });
  await assert.rejects(update("profile", { department: "경영학과" }, "professor"), { status: 403 });
  await assert.rejects(update("profile", { department: "a".repeat(61) }, "member"), { status: 400 });
  await update("profile", { department: "  경영학과  " }, "member");
  assert.equal((await read("leader")).members.find(({ id }) => id === "member").department, "경영학과");
  assert.equal((await read("professor")).members.find(({ id }) => id === "member").department, "경영학과");
  await update("profile", { department: "" }, "member");
  await assert.rejects(update("reopen", {}, "member"), { status: 403 });
  const reopened = await update("reopen", {}, "leader");
  assert.equal(reopened.evaluationOpen, false);
  assert.equal(reopened.evaluationStartedAt, finalized.finalizedAt);
  assert.equal((await update("deadline", { deadline: "2026-12-15" }, "professor")).deadline, "2026-12-15");
  await assert.rejects(update("deadline", { deadline: "2026-12-16" }, "professorPending"), { status: 403 });
  await assert.rejects(update("schedule", { deadline: "2026-12-16" }, "member"), { status: 403 });
  assert.equal((await update("schedule", { meeting: "2026-12-09" }, "member")).deadline, "2026-12-15");
  const file = { path: "abc/result", name: "result.pdf", size: 1024 };
  await assert.rejects(update("finish", { reflection: "팀 회고" }, "member", file), { status: 403 });
  assert.deepEqual((await update("finish", {}, "leader", file)).finish.attachment, file);
  const saved = await update("finish", { reflection: "회고" }, "leader");
  assert.equal(saved.finish.reflection, "회고");
  assert.deepEqual(saved.finish.attachment, file);
  assert.deepEqual((await read("member")).finish.attachment, file);
  assert.equal((await update("finalize", {}, "leader")).evaluationOpen, true);
  await assert.rejects(update("activity", { title: "추가", content: "기록" }, "member"), { status: 409 });
  await assert.rejects(update("finish", { link: "https://example.com/result", reflection: "수정" }, "leader"), { status: 409 });
  await assert.rejects(update("evaluationschedule", schedule, "leader"), { status: 403 });
  await assert.rejects(update("evaluationschedule", schedule, "professorPending"), { status: 403 });
  await assert.rejects(update("evaluationschedule", { ...schedule, releaseAt: "2026-12-06T09:30" }, "professor"), { status: 400 });
  await update("evaluationschedule", schedule, "professor");
  await assert.rejects(update("evaluation", evaluation, "leader"), { status: 409 });
  await assert.rejects(update("selfassessment", { ...self, comment: "" }, "leader"), { status: 400 });
  await assert.rejects(update("selfassessment", { ...self, scores: [1, 2, 3, 4] }, "leader"), { status: 400 });
  await assert.rejects(update("selfassessment", self, "professor"), { status: 403 });
  assert.deepEqual((await update("selfassessment", { ...self, authorId: "member" }, "leader")).selfAssessment, self);
  assert.equal((await read("member")).selfAssessment, undefined);
  assert.equal((await read("member")).selfAssessments, undefined);
  assert.deepEqual((await read("professor")).selfAssessments, { leader: self });
  await update("evaluation", evaluation, "leader");
  assert.deepEqual((await read("professor")).evaluations[0].scores, previous.scores);
  assert.equal((await read("member")).receivedEvaluations, undefined);
  assert.equal((await read("professor")).evaluations.at(-1).authorName, "leader");
  assert.equal((await read("professor")).evaluations.at(-1).privateComment, evaluation.privateComment);
  assert.equal((await read("leader")).evaluations.at(-1).privateComment, undefined);
  await update("feedback", { memberId: "member", content: "발표를 잘 준비했어요." }, "professor");
  await update("feedback", { content: "팀 전체 피드백" }, "professor");
  assert.deepEqual((await read("member")).feedback.map(({ content }) => content), ["발표를 잘 준비했어요.", "팀 전체 피드백"]);
  assert.deepEqual((await read("leader")).feedback.map(({ content }) => content), ["팀 전체 피드백"]);
  assert.equal((await read("professor")).feedback.length, 2);
  await assert.rejects(update("feedback", { activityId: "missing", content: "피드백" }, "professor"), { status: 400 });
  await update("reopen", {}, "leader");
  assert.equal((await read("professor")).evaluations.at(-1).authorName, "leader");
  await assert.rejects(update("evaluation", evaluation, "leader"), { status: 409 });
  await update("finalize", {}, "leader");
  t.mock.timers.setTime(Date.parse("2026-12-06T01:00:00Z"));
  await assert.rejects(update("evaluation", evaluation, "leader"), { status: 409 });
  await assert.rejects(update("selfassessment", self, "leader"), { status: 409 });
  assert.equal((await read("member")).receivedEvaluations, undefined);
  t.mock.timers.setTime(Date.parse("2026-12-06T02:00:00Z"));
  assert.deepEqual((await read("member")).receivedEvaluations, [{ scores: evaluation.scores, comment: evaluation.comment }]);
  assert.deepEqual((await read("other")).receivedEvaluations, []);
  assert.equal((await read("member")).selfAssessments, undefined);
  await assert.rejects(update("evaluationschedule", schedule, "professor"), { status: 409 });
  assert.equal((await update("reopen", {}, "leader")).evaluationReleased, false);
  assert.equal((await read("member")).receivedEvaluations, undefined);
  const refinalized = await update("finalize", {}, "leader");
  assert.equal(refinalized.evaluationOpen, true);
  assert.equal(refinalized.evaluationSchedule, undefined);
  assert.deepEqual((await read("professor")).evaluations.at(-1).scores, evaluation.scores);
});
test("할 일 결과물 검토, 활동 연결, 개인 회고 권한을 적용한다", async () => {
  const members = ["leader", "member", "other"].map((id) => ({ id, name: id }));
  let room = { id: "abc", createdAt: "2026-12-05T00:00:00Z", members, tasks: [], activities: [], evaluations: [],
    professorRequests: { professor: { status: "approved" } } };
  let counter = 0;
  const api = createApi(null, {
    accountTeams: true,
    randomHex: () => String(++counter),
    store: {
      read: async () => structuredClone(room),
      save: async (value) => { room = value; },
      membership: async (account) => ({
        kind: ["leader", "professor"].includes(account) ? account : "member",
        member_id: account,
      }),
    },
  });
  const update = (action, input, account = "member", attachment) =>
    api({ method: "POST" }, `/api/teams/abc/${action}`, input, account, attachment);
  const created = await update("task", {
    title: "조사", date: "2026-12-10", description: "서비스 비교", requiresDeliverable: true,
  });
  const task = created.tasks[0];
  assert.equal(task.description, "서비스 비교");
  const document = (await update("workdocument", { title: "회의록", content: "초안" })).workDocuments[0];
  const secondVersion = await update("workdocument", { ...document, content: "다른 팀원이 이어서 편집" }, "other");
  assert.equal(secondVersion.workDocuments[0].version, 2);
  const blocks = [{ type: "heading", text: "결정 사항" }, { type: "check", text: "자료 확인", checked: true }];
  const converted = (await update("workdocument", { id: document.id, title: document.title, version: 2, blocks })).workDocuments[0];
  assert.deepEqual(converted.blocks, blocks);
  assert.equal(converted.content, "결정 사항\n[x] 자료 확인");
  await assert.rejects(update("workdocument", { ...converted, blocks: [{ type: "check", text: "누락" }] }), { status: 400 });
  await assert.rejects(update("workdocument", { id: converted.id, title: converted.title, version: converted.version, content: "옛 편집기" }), { status: 409 });
  await assert.rejects(update("workdocument", { ...document, content: "오래된 초안" }), { status: 409 });
  await assert.rejects(update("workdocument", { ...document, content: "교수님 수정" }, "professor"), { status: 403 });
  await assert.rejects(update("videocall", { link: "https://meet.google.com.example.com/a" }), { status: 400 });
  assert.equal((await update("videocall", { link: "https://meet.google.com/abc-defg-hij" })).videoCallLink, "https://meet.google.com/abc-defg-hij");
  const firstMeeting = await update("schedule", { deadline: "2026-12-10", meeting: "2099-12-05" }, "leader");
  assert.deepEqual(firstMeeting.meetings, ["2099-12-05"]);
  const secondMeeting = await update("meeting", { date: "2099-12-08" });
  assert.deepEqual(secondMeeting.meetings, ["2099-12-05", "2099-12-08"]);
  assert.equal(nextMeetingDate(secondMeeting, "2099-12-06"), "2099-12-08");
  const changedMeeting = await update("schedule", { previousMeeting: "2099-12-05", meeting: "2099-12-06" });
  assert.deepEqual(changedMeeting.meetings, ["2099-12-06", "2099-12-08"]);
  assert.deepEqual((await update("meeting", { date: "2099-12-08", remove: true })).meetings, ["2099-12-06"]);
  await assert.rejects(update("meeting", { date: "2099-12-08" }, "professor"), { status: 403 });
  await assert.rejects(update("task", { id: task.id, status: "done" }), { status: 409 });
  await assert.rejects(update("task", { id: task.id, remove: true }, "other"), { status: 403 });
  const recorded = await update("activity", { linkedTaskId: task.id, title: "비교", content: "정리했어요." });
  assert.equal(recorded.activities[0].taskId, task.id);
  assert.equal(recorded.tasks[0].review, undefined);
  const activityId = recorded.activities[0].id;
  await assert.rejects(update("activityremove", { id: activityId }, "other"), { status: 403 });
  const edited = await update("activityupdate", { id: activityId, title: "비교 자료", content: "내용 수정" });
  assert.equal(edited.activities[0].title, "비교 자료");
  assert.ok(edited.activities[0].updatedAt);
  await update("activity", { taskId: task.id, title: "제출", content: "검토 요청" }, "member", { name: "draft.pdf" });
  await assert.rejects(update("task", { id: task.id, remove: true }), { status: 409 });
  assert.equal((await update("taskreview", { id: task.id, status: "approved" }, "leader")).tasks[0].status, "done");
  await update("assign", {}, "leader");
  const preferences = await update("preferences", { preferences: ["PPT"] });
  assert.equal(preferences.assigned, true);
  assert.equal(preferences.tasks[0].assigneeId, "member");
  assert.deepEqual(preferences.members.find(({ id }) => id === "member").preferences, ["PPT"]);
  const renamed = await update("profile", { name: "새 이름" });
  assert.equal(renamed.members.find(({ id }) => id === "member").role, "PPT");
  const removed = await update("task", { id: task.id, remove: true });
  assert.equal(removed.tasks.length, 0);
  assert.equal(removed.activities[1].taskTitle, "조사");
  assert.equal((await update("activityremove", { id: activityId })).activities.length, 1);
  await update("reflection", { reflection: "자료 조사를 맡았어요." });
  const reflected = await update("reflection", { reflection: "발표를 맡았어요." }, "other");
  assert.equal(reflected.reflections.member.text, "자료 조사를 맡았어요.");
  assert.equal(reflected.reflections.other.text, "발표를 맡았어요.");
  await assert.rejects(update("reflection", { reflection: "평가" }, "professor"), { status: 403 });
});
test("팀방 생성과 첫 입장에 선택한 학과와 선호 역할을 저장한다", async () => {
  const memberships = new Map();
  let team;
  let sequence = 0;
  const api = createApi(null, {
    accountTeams: true,
    randomHex: (size) => (++sequence).toString(16).padStart(size * 2, "0"),
    store: {
      findInvite: async () => ({ data: structuredClone(team) }),
      membership: async (account) => memberships.get(account),
      participate: async (updated, membership, account) => {
        team = structuredClone(updated);
        memberships.set(account, membership);
      },
    },
  });
  const post = (path, input, account) => api({ method: "POST" }, path, input, account);
  const created = await post("/api/teams", {
    consent: true, name: "마케팅 3조", topic: "팀플", deadline: "2030-01-02", size: 4,
    memberName: "팀장", department: " 경영학과 ", preferences: ["PPT", "자료조사"],
  }, "leader");
  assert.equal(created.team.members[0].department, "경영학과");
  assert.equal(created.team.members[0].role, "PPT · 자료조사");
  const join = { code: team.memberCode, name: "팀원", consent: true };
  await assert.rejects(post("/api/join", { ...join, preferences: ["PPT", "PPT"] }, "member"), { status: 400 });
  await assert.rejects(post("/api/join", { ...join, department: "a".repeat(61) }, "member"), { status: 400 });
  assert.equal(memberships.has("member"), false);
  const joined = await post("/api/join", { ...join, department: "시각디자인학과", preferences: ["발표"] }, "member");
  assert.equal(joined.team.members[1].department, "시각디자인학과");
  assert.deepEqual(joined.team.members[1].preferences, ["발표"]);
  assert.equal(joined.team.members[1].role, "발표");
  const rejoined = await post("/api/join", { ...join, department: "다른 학과" }, "member");
  assert.equal(rejoined.team.members[1].department, "시각디자인학과");
  const optional = await post("/api/join", join, "another");
  assert.equal(optional.team.members[2].department, undefined);
  assert.deepEqual(optional.team.members[2].preferences, []);
});

test("초대 링크의 재입장 확인은 참여 정보를 변경하지 않는다", async () => {
  const team = {
    id: "team", memberCode: "M-123", professorCode: "P-123",
    evaluations: [], professorRequests: { professor: { status: "pending", verification: "ABCD" } },
  };
  const memberships = {
    member: { kind: "member", member_id: "member" },
    professor: { kind: "professor", member_id: null },
  };
  const api = createApi(null, {
    accountTeams: true,
    store: {
      findInvite: async () => ({ data: team }),
      membership: async (account) => memberships[account],
      participate: () => assert.fail("재입장 확인 중 참여 정보를 추가했습니다."),
      save: () => assert.fail("재입장 확인 중 팀방을 변경했습니다."),
    },
  });
  const check = (code, account) => api({ method: "POST" }, "/api/join", { code, checkOnly: true }, account);
  assert.equal((await check("M-123", "member")).team.viewer.memberId, "member");
  assert.deepEqual(await check("M-123", "newcomer"), { alreadyJoined: false });
  assert.deepEqual(await check("P-123", "newcomer"), { alreadyJoined: false });
  assert.deepEqual(await check("P-123", "professor"), { pending: true, verification: "ABCD" });
  team.professorRequests.professor.status = "approved";
  assert.equal((await check("P-123", "professor")).team.viewer.kind, "professor");
  team.professorRequests.professor.status = "revoked";
  await assert.rejects(check("P-123", "professor"), { status: 403 });
});
let server;
async function start() {
  server = spawn(process.execPath, ["server/index.mjs"], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let log = "";
  server.stderr.on("data", (chunk) => {
    log += chunk;
  });
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) return;
    } catch {}
    if (server.exitCode !== null) throw new Error(log);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("테스트 서버가 시작되지 않았습니다. " + log);
}
async function stop() {
  if (server.exitCode !== null) return;
  await new Promise((resolve) => {
    server.once("exit", resolve);
    server.kill("SIGTERM");
  });
}
async function api(route, data, token) {
  const response = await fetch(`http://127.0.0.1:${port}/api${route}`, {
    method: data === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Cookie: token } : {}),
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  });
  return { status: response.status, data: await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0] };
}
test("팀방 협업·권한·서버 재시작 검증", async (t) => {
  await start();
  t.after(async () => {
    await stop();
    await rm(dataDir, { recursive: true, force: true });
  });
  const password = "test-account-password";
  async function signup(name) {
    const result = await api("/account/signup", { name, email: `${name}@example.com`, password });
    assert.equal(result.status, 200);
    return result.cookie;
  }
  let leaderCookie = await signup("leader");
  const memberCookie = await signup("member");
  const professorCookie = await signup("professor");
  const outsiderCookie = await signup("outsider");
  await t.test("문의 내용을 서버에 저장하고 사전 신청은 거절", async () => {
    const contact = { name: "문의자", email: "contact@example.com", message: "팀 초대 문의", consent: true };
    assert.equal((await api("/submissions", { ...contact, kind: "preregister" })).status, 400);
    assert.equal((await api("/submissions", { ...contact, kind: "contact" })).status, 200);
    const database = new DatabaseSync(path.join(dataDir, "dagachi.sqlite"), { readOnly: true });
    try {
      const entry = database.prepare("SELECT data FROM submissions WHERE kind = 'contact'").get();
      assert.equal(JSON.parse(entry.data).message, contact.message);
    } finally {
      database.close();
    }
  });
  let leader, member, professor, outsider;
  let room;
  await t.test(
    "예시 팀방 생성, 동의·날짜 검증, 인증 없는 열람 차단",
    async () => {
      const values = {
        name: "마케팅관리 팀플",
        topic: "시장과 타깃 분석",
        deadline: "2026-11-06",
        size: 4,
        memberName: "김나나",
        example: true,
        consent: true,
      };
      assert.equal(
        (await api("/teams", { ...values, consent: false }, leaderCookie)).status,
        400,
      );
      assert.equal(
        (await api("/teams", { ...values, deadline: "2026-02-31" }, leaderCookie)).status,
        400,
      );
      const result = await api("/teams", values, leaderCookie);
      assert.equal(result.status, 200);
      leader = result.data;
      room = leader.team.id;
      assert.equal(leader.team.tasks.length, 7);
      assert.equal(leader.team.tasks[0].date, "2026-10-20");
      assert.equal((await api(`/teams/${room}`)).status, 401);
    },
  );
  await t.test("팀원과 교수님의 별도 초대 및 교수님 쓰기 차단", async () => {
    member = (
      await api("/join", {
        code: leader.team.memberCode,
        name: "이하늘",
        consent: true,
      }, memberCookie)
    ).data;
    professor = (await api("/join", { code: leader.team.professorCode }, professorCookie)).data;
    const joinedAgain = await api("/join", {
      code: leader.team.memberCode, name: "다른 이름", consent: true,
    }, memberCookie);
    assert.equal(joinedAgain.data.team.viewer.memberId, member.team.viewer.memberId);
    assert.equal(joinedAgain.data.team.members.length, 2);
    const login = await api("/account/login", { email: "leader@example.com", password });
    assert.equal(login.status, 200);
    assert.notEqual(login.cookie, leaderCookie);
    leaderCookie = login.cookie;
    const ownRooms = await api("/teams", undefined, leaderCookie);
    assert.deepEqual(ownRooms.data.rooms.map(({ id }) => id), [room]);
    assert.equal(member.team.viewer.kind, "member");
    assert.equal(professor.team.viewer.kind, "professor");
    assert.equal(member.team.memberCode, undefined);
    assert.equal(member.team.professorCode, undefined);
    assert.equal(
      (
        await api(
          `/teams/${room}/activity`,
          { title: "위조", content: "차단" },
          professorCookie,
        )
      ).status,
      403,
    );
    outsider = (
      await api("/teams", {
        name: "다른 팀",
        topic: "검증",
        deadline: "2026-11-06",
        memberName: "외부인",
        consent: true,
      }, outsiderCookie)
    ).data;
    assert.equal(
      (await api(`/teams/${room}`, undefined, outsiderCookie)).status,
      403,
    );
  });
  await t.test("선호 저장·역할 배정·다른 팀원 할 일 수정 차단", async () => {
    assert.equal(
      (
        await api(
          `/teams/${room}/preferences`,
          { preferences: ["자료조사"] },
          leaderCookie,
        )
      ).status,
      200,
    );
    await api(
      `/teams/${room}/preferences`,
      { preferences: ["PPT", "발표"] },
      memberCookie,
    );
    assert.equal(
      (await api(`/teams/${room}/assign`, {}, memberCookie)).status,
      403,
    );
    const result = await api(`/teams/${room}/assign`, {}, leaderCookie);
    assert.equal(result.data.assigned, true);
    const memberTask = result.data.tasks.find(
      (task) => task.title === "PPT 제작",
    );
    assert.equal(memberTask.assigneeId, member.team.viewer.memberId);
    const leaderTask = result.data.tasks.find(
      (task) => task.title === "시장조사",
    );
    assert.equal(
      (
        await api(
          `/teams/${room}/task`,
          { id: leaderTask.id, status: "done" },
          memberCookie,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await api(
          `/teams/${room}/task`,
          { id: memberTask.id, status: "done" },
          memberCookie,
        )
      ).status,
      200,
    );
  });
  await t.test(
    "활동 기록 공유, 링크 검증 및 상호 평가의 공개 범위",
    async () => {
      assert.equal(
        (
          await api(
            `/teams/${room}/activity`,
            { title: "조사", content: "내용", link: "javascript:alert(1)" },
            memberCookie,
          )
        ).status,
        400,
      );
      await api(
        `/teams/${room}/activity`,
        {
          title: "경쟁 서비스 비교",
          content: "자료를 비교하고 인사이트를 정리했어요.",
          link: "https://example.com/research",
        },
        memberCookie,
      );
      const read = await api(`/teams/${room}`, undefined, professorCookie);
      assert.equal(read.data.activities.length, 1);
      await api(
        `/teams/${room}/evaluation`,
        {
          targetId: leader.team.viewer.memberId,
          scores: [5, 4, 5],
          comment: "성실하게 참여했어요.",
        },
        memberCookie,
      );
      const leaderView = (await api(`/teams/${room}`, undefined, leaderCookie))
        .data;
      const professorView = (
        await api(`/teams/${room}`, undefined, professorCookie)
      ).data;
      assert.deepEqual(leaderView.evaluations, []);
      assert.equal(professorView.evaluations.length, 1);
      assert.equal(professorView.evaluations[0].authorName, "이하늘");
      assert.equal(professorView.evaluations[0].comment, "성실하게 참여했어요.");
      const authorView = (await api(`/teams/${room}`, undefined, memberCookie)).data;
      assert.equal(authorView.evaluations.length, 1);
      assert.equal(authorView.evaluations[0].comment, "성실하게 참여했어요.");
      const third = (
        await api("/join", {
          code: leader.team.memberCode,
          name: "박초록",
          consent: true,
        }, outsiderCookie)
      ).data;
      assert.equal(third.team.evaluations.length, 0);
    },
  );
  await t.test("프로필과 일정 저장, 팀원 일정 변경 차단", async () => {
    assert.equal(
      (
        await api(
          `/teams/${room}/schedule`,
          { deadline: "2026-11-07", meeting: "2026-10-25" },
          memberCookie,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await api(
          `/teams/${room}/schedule`,
          { deadline: "2026-11-07", meeting: "2026-10-25" },
          leaderCookie,
        )
      ).status,
      200,
    );
    const result = await api(
      `/teams/${room}/profile`,
      { name: "이하늘 수정", role: "자료 담당", deadline: "2026-11-01" },
      memberCookie,
    );
    assert.equal(
      result.data.members.find((m) => m.id === member.team.viewer.memberId)
        .name,
      "이하늘 수정",
    );
  });
  await t.test("서버 재시작 후 팀·활동·일정·로그인 보존", async () => {
    await stop();
    await start();
    const result = await api(`/teams/${room}`, undefined, leaderCookie);
    assert.equal(result.status, 200);
    assert.equal(result.data.activities.length, 1);
    assert.equal(result.data.meeting, "2026-10-25");
    assert.equal(
      result.data.tasks.find((task) => task.title === "PPT 제작").status,
      "done",
    );
  });
});

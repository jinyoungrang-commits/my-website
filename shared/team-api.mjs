import { teamNews } from "./team-news.mjs";
import { meetingDates, nextMeetingDate } from "./team-schedule.mjs";
import { feedbackForViewer } from "./team-feedback.mjs";
import { rolePreferences } from "./team-roles.mjs";

const koreaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
});

export const fail = (message, status = 400) => {
  const error = new Error(message);
  error.status = status;
  throw error;
};

export function createApi(db, { randomHex, hashToken, accountTeams = false, store }) {
  const id = () => randomHex(10);
  const hash = hashToken;
  const inviteLifetime = 7 * 24 * 60 * 60 * 1000;
  const newExpiry = () => new Date(Date.now() + inviteLifetime).toISOString();
  const text = (value, name, max = 200, optional = false) => {
    if (
      typeof value !== "string" ||
      (!optional && !value.trim()) ||
      value.length > max
    )
      fail(`${name}을(를) 확인해 주세요.`);
    return value.trim();
  };
  function selectedPreferences(value, optional = false) {
    const selected = value === undefined && optional ? [] : value;
    if (!Array.isArray(selected) || (!optional && selected.length < 1) || selected.length > 2 ||
        new Set(selected).size !== selected.length || selected.some((item) => !rolePreferences.includes(item)))
      fail("선호하는 일을 1~2개 선택해 주세요.");
    return selected;
  }
  function initialMemberDetails(input) {
    const preferences = store ? selectedPreferences(input.preferences, true) : [];
    const department = store && input.department !== undefined ? text(input.department, "학과", 60, true) : "";
    return {
      role: preferences.length ? preferences.join(" · ") : "선호 선택 중",
      preferences,
      ...(department ? { department } : {}),
    };
  }
  const date = (value) => {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value || "") ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value + "T00:00:00Z").toISOString().slice(0, 10) !== value
    )
      fail("올바른 날짜를 입력해 주세요.");
    return value;
  };
  function setMeetings(team, dates) {
    team.meetings = [...new Set(dates)].sort();
    if (team.meetings.length > 200) fail("회의는 200개까지 등록할 수 있어요.");
    team.meeting = nextMeetingDate(team, koreaDate.format(new Date()));
  }
  function archiveMember(team, member) {
    team.members = team.members.filter(({ id }) => id !== member.id);
    team.formerMembers ||= [];
    team.formerMembers.push({ id: member.id, name: member.name });
    for (const task of team.tasks) {
      if (task.assigneeId === member.id && task.status !== "done") task.assigneeId = null;
    }
  }
  const evaluationTime = (value) => {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))
      fail("평가 일정의 날짜와 시간을 입력해 주세요.");
    date(value.slice(0, 10));
    return new Date(value + ":00+09:00").toISOString();
  };
  const save = store?.save ?? ((team) =>
    db
      .prepare(
        accountTeams
          ? "INSERT INTO teams (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data"
          : "INSERT OR REPLACE INTO teams (id, data) VALUES (?, ?)",
      )
      .run(team.id, JSON.stringify(team)));
  const read = store?.read ?? ((teamId) => {
    const row = db.prepare("SELECT data FROM teams WHERE id = ?").get(teamId);
    if (!row) fail("팀방을 찾을 수 없어요.", 404);
    return JSON.parse(row.data);
  });
  const newSession = (teamId, memberId, kind) => {
    const token = randomHex(32);
    db.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?)").run(
      hash(token),
      teamId,
      memberId,
      kind,
    );
    return token;
  };
  const membership = store?.membership ?? ((accountId, teamId) => db.prepare(
    "SELECT member_id, kind FROM account_teams WHERE account_id = ? AND team_id = ?",
  ).get(accountId, teamId));
  async function participate(team, auth, accountId, operation) {
    if (store) {
      await store.participate(team, auth, accountId, operation);
      return { team: view(team, auth) };
    }
    if (operation !== "observe") await save(team);
    if (accountTeams) {
      db.prepare("INSERT INTO account_teams VALUES (?, ?, ?, ?)")
        .run(accountId, team.id, auth.member_id, auth.kind);
      return { team: view(team, auth) };
    }
    return { team: view(team, auth), token: newSession(team.id, auth.member_id, auth.kind) };
  }
  async function session(req, teamId, accountId) {
    if (accountTeams) {
      const found = await membership(accountId, teamId);
      if (!found) fail("초대 코드로 팀방에 먼저 입장해 주세요.", 403);
      if (found.revoked_at) fail("이 팀방의 접근 권한이 해제됐어요.", 403);
      return found;
    }
    const token = (req.headers.authorization || "").replace(/^Bearer /, "");
    const found = db
      .prepare("SELECT * FROM sessions WHERE token = ? AND team_id = ?")
      .get(hash(token), teamId);
    if (!found) fail("초대 코드로 팀방에 다시 입장해 주세요.", 401);
    return found;
  }
  function view(team, auth, accountId) {
    if (store && auth.kind === "professor" &&
        team.professorRequests?.[accountId]?.status !== "approved")
      fail("팀장 승인이 필요해요. 교수님용 초대 링크에서 열람을 요청해 주세요.", 403);
    const result = structuredClone(team);
    const leader = auth.kind === "leader";
    delete result.recoveryHash;
    if (store) {
      result.news = teamNews(team, auth);
      result.feedback = feedbackForViewer(team, auth);
      const now = Date.now();
      result.evaluationOpen = Boolean(team.finalizedAt) &&
        !(now >= Date.parse(team.evaluationSchedule?.deadlineAt));
      result.evaluationReleased = Boolean(team.finalizedAt) &&
        now >= Date.parse(team.evaluationSchedule?.releaseAt);
      if (leader) {
        result.inviteExpiresAt ||= new Date(Date.parse(team.createdAt) + inviteLifetime).toISOString();
        result.professorRequests = Object.entries(team.professorRequests || {})
          .map(([account, request]) => ({ account, ...request }));
      } else {
        delete result.professorRequests;
        delete result.inviteExpiresAt;
      }
    }
    if (!leader) {
      delete result.memberCode;
      delete result.professorCode;
    }
    if (auth.kind !== "professor") {
      const ownAssessment = result.selfAssessments?.[auth.member_id];
      delete result.selfAssessments;
      if (ownAssessment) result.selfAssessment = ownAssessment;
      result.evaluations = result.evaluations
        .filter((evaluation) => evaluation.authorId === auth.member_id)
        .map(({ authorId, authorName, privateComment, ...evaluation }) => evaluation);
      if (result.evaluationReleased) {
        result.receivedEvaluations = team.evaluations
          .filter(({ targetId, createdAt }) => targetId === auth.member_id && createdAt >= (team.evaluationStartedAt || team.finalizedAt))
          .map(({ scores, comment }) => ({ scores, comment }))
          .sort((a, b) => a.scores.join().localeCompare(b.scores.join()) || a.comment.localeCompare(b.comment));
      }
    }
    result.viewer = { memberId: auth.member_id, kind: auth.kind };
    return result;
  }
  function tasksFor(deadline) {
    return [
      ["브랜드 선정", 17, "자료조사"],
      ["시장조사", 14, "자료조사"],
      ["경쟁사 분석", 14, "자료조사"],
      ["타깃 정의", 10, "아이디어"],
      ["전략 아이디어", 7, "아이디어"],
      ["PPT 제작", 3, "PPT"],
      ["발표 준비", 0, "발표"],
    ].map(([title, offset, category]) => {
      const d = new Date(deadline + "T12:00:00Z");
      d.setUTCDate(d.getUTCDate() - offset);
      return {
        id: id(),
        title,
        date: d.toISOString().slice(0, 10),
        category,
        assigneeId: null,
        status: "todo",
      };
    });
  }
  async function api(req, pathname, input, accountId, attachment) {
    if (pathname === "/api/health") return { ok: true };
    if (store && pathname === "/api/recover" && req.method === "POST") {
      if (!accountId) fail("먼저 게스트로 시작하거나 로그인해 주세요.", 401);
      const code = text(input.code, "팀장 복구 코드", 50).toUpperCase();
      if (!/^R-[A-F0-9]{48}$/.test(code)) fail("팀장 복구 코드를 확인해 주세요.");
      return { id: await store.recover(accountId, await hash(code)) };
    }
    if (accountTeams && (pathname === "/api/join" || /^\/api\/teams(?:\/|$)/.test(pathname))) {
      if (!accountId) fail("팀방을 사용하려면 로그인해 주세요.", 401);
      if (pathname === "/api/teams" && req.method === "GET") {
        if (store) return { rooms: await store.rooms(accountId) };
        return { rooms: db.prepare(`
          SELECT teams.id, json_extract(data, '$.name') AS name, account_teams.kind
          FROM account_teams JOIN teams ON teams.id = account_teams.team_id
          WHERE account_id = ? ORDER BY json_extract(data, '$.createdAt') DESC
        `).all(accountId) };
      }
    }
    if (pathname === "/api/teams" && req.method === "POST") {
      if (input.consent !== true) fail("저장·공유 동의가 필요해요.");
      const memberId = id();
      const deadline = date(input.deadline);
      const size = Number(input.size || 4);
      if (!Number.isInteger(size) || size < 1 || size > 20)
        fail("팀 인원은 1~20명으로 설정해 주세요.");
      const team = {
        id: id(),
        name: text(input.name, "팀 이름", 80),
        topic: text(input.topic, "프로젝트 주제", 500),
        deadline,
        size,
        meeting: "",
        assigned: false,
        example: !!input.example,
        memberCode: "M-" + randomHex(8).toUpperCase(),
        professorCode: "P-" + randomHex(8).toUpperCase(),
        ...(store ? { inviteExpiresAt: newExpiry() } : {}),
        members: [
          {
            id: memberId,
            name: text(input.memberName, "내 이름", 40),
            ...initialMemberDetails(input),
            deadline,
            leader: true,
          },
        ],
        tasks: input.example ? tasksFor(deadline) : [],
        activities: [],
        evaluations: [],
        createdAt: new Date().toISOString(),
      };
      return participate(team, { kind: "leader", member_id: memberId }, accountId, "create");
    }
    if (pathname === "/api/join" && req.method === "POST") {
      const code = text(input.code, "초대 코드", 50).toUpperCase();
      const row = store ? await store.findInvite(code) : db
        .prepare(
          "SELECT data FROM teams WHERE json_extract(data, '$.memberCode') = ? OR json_extract(data, '$.professorCode') = ?",
        )
        .get(code, code);
      if (!row)
        fail(
          accountTeams
            ? "초대 코드를 찾을 수 없어요. 팀장에게 이 사이트에서 발급한 초대 링크를 다시 받아 주세요."
            : "초대 코드를 이 브라우저에서 찾을 수 없어요. 체험판 팀방은 팀을 만든 브라우저에서만 열 수 있어요.",
          404,
        );
      const team = store ? row.data : JSON.parse(row.data);
      const prior = accountTeams ? await membership(accountId, team.id) : null;
      if (prior?.revoked_at) fail("이 팀방의 접근 권한이 해제됐어요.", 403);
      const professor = code === team.professorCode;
      if (prior && (!store || prior.kind !== "professor" ||
          team.professorRequests?.[accountId]?.status === "approved"))
        return { team: view(team, prior, accountId) };
      if (input.checkOnly === true) {
        const previous = prior?.kind === "professor" && team.professorRequests?.[accountId];
        if (previous?.status === "revoked")
          fail("열람 권한이 해제되었어요. 팀장에게 문의해 주세요.", 403);
        if (previous?.status === "pending")
          return { pending: true, verification: previous.verification };
        return { alreadyJoined: false };
      }
      if (store && Date.now() >= (team.inviteExpiresAt
          ? Date.parse(team.inviteExpiresAt) : Date.parse(team.createdAt) + inviteLifetime))
        fail("초대가 만료됐어요. 팀장에게 새 초대를 받아 주세요.", 410);
      if (store && professor) {
        team.professorRequests ||= {};
        const previous = team.professorRequests[accountId];
        if (previous?.status === "revoked")
          fail("열람 권한이 해제되었어요. 팀장에게 문의해 주세요.", 403);
        if (previous?.status === "pending")
          return { pending: true, verification: previous.verification };
        if (Object.keys(team.professorRequests).length >= 30)
          fail("교수님 열람 요청이 너무 많아요. 팀장에게 문의해 주세요.", 409);
        const verification = randomHex(4).toUpperCase();
        team.professorRequests[accountId] = {
          name: text(input.name, "교수님 이름", 40), verification, status: "pending", createdAt: new Date().toISOString(),
        };
        if (prior) await save(team);
        else await store.participate(team, { kind: "professor", member_id: null }, accountId, "join");
        return { pending: true, verification };
      }
      if (prior) fail("교수님용 초대 링크에서 열람을 요청해 주세요.", 403);
      if (store && team.finalizedAt) fail("마무리가 확정된 팀방은 새 팀원이 참여할 수 없어요.", 409);
      let memberId = null;
      if (!professor) {
        if (input.consent !== true) fail("저장·공유 동의가 필요해요.");
        if (team.members.length >= team.size) fail("팀방의 정원이 찼어요.");
        memberId = id();
        team.members.push({
          id: memberId,
          name: text(input.name, "내 이름", 40),
          ...initialMemberDetails(input),
          deadline: team.deadline,
          leader: false,
        });
      }
      const kind = professor ? "professor" : "member";
      return participate(team, { kind, member_id: memberId }, accountId, professor ? "observe" : "join");
    }
    if (pathname === "/api/submissions" && req.method === "POST") {
      if (input.kind !== "contact") fail("지원하지 않는 접수 유형이에요.", 400);
      const category = input.category || "other";
      if (!["bug", "suggestion", "classroom", "deletion", "other"].includes(category))
        fail("문의 유형을 확인해 주세요.");
      const data = {
        category,
        name: text(input.name, "이름", 40),
        email: text(input.email, "이메일", 200),
        message: text(input.message, "내용", 4000),
      };
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email))
        fail("이메일 주소를 확인해 주세요.");
      if (!input.consent) fail("개인정보 수집 동의가 필요해요.");
      if (store) {
        if (input.consent !== true) fail("개인정보 수집 동의가 필요해요.");
        await store.submit(id(), data, accountId);
        return { ok: true };
      }
      db.prepare("INSERT INTO submissions VALUES (?, ?, ?, ?)").run(
        id(),
        "contact",
        JSON.stringify(data),
        new Date().toISOString(),
      );
      return { ok: true };
    }
    const match = pathname.match(/^\/api\/teams\/([a-f0-9]+)(?:\/([a-z]+))?$/);
    if (!match) fail("요청을 찾을 수 없어요.", 404);
    const team = await read(match[1]);
    const auth = await session(req, match[1], accountId);
    const action = match[2];
    if (req.method === "GET" && !action) {
      const result = view(team, auth, accountId);
      if (store?.newsSeen) result.newsSeen = await store.newsSeen(accountId, team.id);
      return result;
    }
    if (req.method !== "POST" || !action)
      fail("지원하지 않는 요청이에요.", 405);
    if (store && action === "readnews") {
      if (auth.kind === "professor" && team.professorRequests?.[accountId]?.status !== "approved")
        fail("팀장 승인이 필요해요.", 403);
      const latest = teamNews(team, auth);
      if (!Object.hasOwn(latest, input.topic) || typeof input.through !== "string" ||
          !Number.isFinite(Date.parse(input.through)) || new Date(input.through).toISOString() !== input.through ||
          input.through > latest[input.topic]) fail("확인한 소식의 범위가 올바르지 않아요.");
      await store.markNewsRead(accountId, team.id, input.topic, input.through);
      return { ok: true };
    }
    if (store && action === "evaluationschedule") {
      if (auth.kind !== "professor" || team.professorRequests?.[accountId]?.status !== "approved")
        fail("열람 권한을 받은 교수님만 평가 일정을 설정할 수 있어요.", 403);
      if (!team.finalizedAt) fail("프로젝트 마무리가 확정된 뒤에 평가 일정을 설정할 수 있어요.", 409);
      const now = Date.now();
      if (now >= Date.parse(team.evaluationSchedule?.releaseAt))
        fail("학생에게 결과가 공개된 뒤에는 평가 일정을 변경할 수 없어요.", 409);
      const deadlineAt = evaluationTime(input.deadlineAt);
      const releaseAt = evaluationTime(input.releaseAt);
      if (deadlineAt !== team.evaluationSchedule?.deadlineAt && Date.parse(deadlineAt) <= now)
        fail("평가 마감은 현재보다 뒤로 설정해 주세요.");
      if (releaseAt < deadlineAt)
        fail("결과 공개는 평가 마감과 같거나 그 이후로 설정해 주세요.");
      team.evaluationSchedule = { deadlineAt, releaseAt };
      await save(team);
      return view(team, auth, accountId);
    }
    if (store && action === "leave") {
      if (auth.kind === "leader") fail("팀장은 팀방에서 나갈 수 없어요.", 403);
      if (auth.kind === "professor") {
        if (team.professorRequests?.[accountId]?.status !== "approved") fail("승인된 팀방만 나갈 수 있어요.", 403);
        delete team.professorRequests[accountId];
      } else {
        const member = team.members.find(({ id }) => id === auth.member_id);
        if (!member) fail("팀방 참여 정보를 찾을 수 없어요.", 404);
        if (team.finalizedAt) {
          team.departedAfterFinalizing ||= [];
          team.departedAfterFinalizing.push(member.id);
        } else {
          archiveMember(team, member);
        }
      }
      await store.leaveTeam(team, accountId);
      return { ok: true };
    }
    if (store && action === "deadline") {
      const approvedProfessor = auth.kind === "professor" && team.professorRequests?.[accountId]?.status === "approved";
      if (auth.kind !== "leader" && !approvedProfessor)
        fail("팀장과 열람 권한을 받은 교수님만 최종 제출일을 변경할 수 있어요.", 403);
      if (team.finalizedAt) fail("마무리를 확정한 팀방의 최종 제출일은 변경할 수 없어요.", 409);
      team.deadline = date(input.deadline);
      await save(team);
      return view(team, auth, accountId);
    }
    if (store && action === "feedback") {
      const professor = team.professorRequests?.[accountId];
      if (auth.kind !== "professor" || professor?.status !== "approved")
        fail("팀장이 승인한 교수님만 피드백을 남길 수 있어요.", 403);
      const content = text(input.content, "피드백 내용", 2000);
      const member = input.memberId && team.members.find(({ id }) => id === input.memberId);
      const activity = input.activityId && team.activities.find(({ id }) => id === input.activityId);
      if ((input.memberId && !member) || (input.activityId && !activity) || (member && activity))
        fail("피드백 대상을 확인해 주세요.");
      team.feedback ||= [];
      if (team.feedback.length >= 100) fail("팀방에 피드백을 더 저장할 수 없어요.", 409);
      team.feedback.push({
        id: id(),
        authorName: professor.name,
        content,
        ...(member ? { targetName: member.name, recipientId: member.id } : {}),
        ...(activity ? { activityTitle: activity.title, recipientId: activity.authorId } : {}),
        createdAt: new Date().toISOString(),
      });
      await save(team);
      return view(team, auth, accountId);
    }
    if (auth.kind === "professor") fail("교수님은 열람만 할 수 있어요.", 403);
    const departmentOnly = action === "profile" && Object.hasOwn(input, "department") && Object.keys(input).length === 1;
    if (store && team.finalizedAt && !departmentOnly && !["evaluation", "selfassessment", "professor", "invites", "recovery", "finalize", "reopen"].includes(action))
      fail("마무리를 확정한 팀방의 기록은 수정할 수 없어요.", 409);
    const me = team.members.find((m) => m.id === auth.member_id);
    if (store && action === "removemember") {
      if (auth.kind !== "leader") fail("팀장만 팀원을 내보낼 수 있어요.", 403);
      const removed = team.members.find((member) => member.id === input.memberId && !member.leader);
      if (!removed) fail("내보낼 팀원을 찾을 수 없어요.", 404);
      archiveMember(team, removed);
      team.memberCode = "M-" + randomHex(8).toUpperCase();
      await store.removeMember(team, accountId, removed.id);
      return view(team, auth, accountId);
    }
    if (store && ["recovery", "invites", "professor"].includes(action)) {
      if (auth.kind !== "leader") fail("팀장만 변경할 수 있어요.", 403);
      if (action === "recovery") {
        const recoveryCode = "R-" + randomHex(24).toUpperCase();
        team.recoveryHash = await hash(recoveryCode);
        await save(team);
        return { ...view(team, auth, accountId), recoveryCode };
      }
      if (action === "invites") {
        team.memberCode = "M-" + randomHex(8).toUpperCase();
        team.professorCode = "P-" + randomHex(8).toUpperCase();
        team.inviteExpiresAt = newExpiry();
      } else {
        const request = Object.hasOwn(team.professorRequests || {}, input.account)
          ? team.professorRequests[input.account] : null;
        if (!request || !["approved", "revoked"].includes(input.status))
          fail("요청을 확인해 주세요.");
        request.status = input.status;
      }
      await save(team);
      return view(team, auth, accountId);
    }
    if (action === "preferences") {
      me.preferences = selectedPreferences(input.preferences);
      me.role = me.preferences.join(" · ");
    } else if (action === "assign") {
      if (auth.kind !== "leader") fail("팀장만 역할을 추천할 수 있어요.", 403);
      if (!store && !me.preferences.length) fail("먼저 선호하는 일을 선택해 주세요.");
      const loads = Object.fromEntries(team.members.map((m) => [m.id, 0]));
      if (store) for (const task of team.tasks) {
        if ((task.status !== "todo" || task.review) && Object.hasOwn(loads, task.assigneeId)) loads[task.assigneeId]++;
      }
      team.tasks.forEach((task) => {
        if (store && (task.status !== "todo" || task.review)) return;
        if (task.status === "done" && team.formerMembers?.some((member) => member.id === task.assigneeId))
          return;
        const preferred = team.members.filter((m) =>
          m.preferences.includes(task.category),
        );
        const pool = preferred.length ? preferred : team.members;
        const member = [...pool].sort((a, b) => loads[a.id] - loads[b.id])[0];
        if (task.assigneeId !== member.id) task.assignedAt = new Date().toISOString();
        task.assigneeId = member.id;
        loads[member.id]++;
      });
      team.assigned = true;
    } else if (store && action === "reopen") {
      if (auth.kind !== "leader") fail("팀장만 마무리 확정을 취소할 수 있어요.", 403);
      if (!team.finalizedAt) return view(team, auth, accountId);
      team.evaluationStartedAt ||= team.finalizedAt;
      delete team.finalizedAt;
      for (const member of [...team.members]) {
        if (team.departedAfterFinalizing?.includes(member.id)) archiveMember(team, member);
      }
      delete team.departedAfterFinalizing;
    } else if (store && action === "finalize") {
      if (auth.kind !== "leader") fail("팀장만 프로젝트 마무리를 확정할 수 있어요.", 403);
      if (team.finalizedAt) return view(team, auth, accountId);
      team.finalizedAt = new Date().toISOString();
      team.evaluationStartedAt ||= team.finalizedAt;
      if (Date.now() >= Date.parse(team.evaluationSchedule?.deadlineAt)) delete team.evaluationSchedule;
    } else if (store && action === "finish") {
      if (auth.kind !== "leader") fail("팀장만 마무리 내용을 저장할 수 있어요.", 403);
      const previous = team.finish;
      const activityId = attachment ? "" : text(input.activityId || "", "결과물", 40, true);
      const keepsAttachment = !activityId && input.removeAttachment !== true && previous?.attachment;
      const file = attachment || (keepsAttachment ? previous.attachment : null);
      const link = text(input.link || "", "최종 결과물 링크", 2000, true);
      if (activityId && !team.activities.some((item) => item.id === activityId && item.attachment))
        fail("팀방에 첨부된 결과물을 선택해 주세요.");
      if (link && !URL.canParse(link)) fail("올바른 결과물 링크를 입력해 주세요.");
      if (link && !["http:", "https:"].includes(new URL(link).protocol))
        fail("http 또는 https 링크를 입력해 주세요.");
      const reflection = text(input.reflection ?? "", "팀 회고", 4000, true);
      if (!activityId && !link && !file && !reflection && !previous) fail("저장할 파일, 링크 또는 팀 회고를 추가해 주세요.");
      team.finish = {
        activityId, link, reflection,
        ...(file ? { attachment: file, attachmentId: attachment ? id() : previous.attachmentId } : {}),
        updatedAt: new Date().toISOString(),
      };
      await save(team);
      if (previous?.attachment && previous.attachment.path !== file?.path)
        await store.removeAttachment?.(previous.attachment.path);
      return view(team, auth, accountId);
    } else if (store && action === "workdocument") {
      const title = text(input.title, "문서 제목", 100);
      team.workDocuments ||= [];
      const previous = input.id ? team.workDocuments.find(({ id }) => id === input.id) : null;
      if (input.id && !previous) fail("문서를 찾을 수 없어요.", 404);
      if (previous && input.version !== previous.version)
        fail("다른 팀원이 먼저 저장했어요. 최신 내용과 내 초안을 확인해 주세요.", 409);
      if (!previous && team.workDocuments.length >= 30) fail("공동 문서는 30개까지 만들 수 있어요.", 409);
      let content = input.content;
      let blocks;
      if (input.blocks !== undefined) {
        if (!Array.isArray(input.blocks) || input.blocks.length < 1 || input.blocks.length > 40)
          fail("문서에 블록을 1~40개 넣어 주세요.");
        blocks = input.blocks.map((block) => {
          if (!block || !["heading", "text", "check"].includes(block.type) || typeof block.text !== "string" ||
              (block.type === "check" && typeof block.checked !== "boolean"))
            fail("문서 블록 내용을 확인해 주세요.");
          return { type: block.type, text: block.text, ...(block.type === "check" ? { checked: block.checked } : {}) };
        });
        content = blocks.map((block) => block.type === "check" ? `${block.checked ? "[x]" : "[ ]"} ${block.text}` : block.text).join("\n");
      } else if (previous?.blocks) {
        fail("이 문서는 블록으로 작성되었어요. 페이지를 새로고침한 뒤 편집해 주세요.", 409);
      }
      if (typeof content !== "string" || content.length > 6000) fail("문서는 6,000자까지 저장할 수 있어요.");
      const document = {
        id: previous?.id || id(), title, content, version: (previous?.version ?? 0) + 1,
        updatedAt: new Date().toISOString(), updatedBy: me.name,
        ...(blocks ? { blocks } : {}),
      };
      team.workDocuments = [document, ...team.workDocuments.filter(({ id }) => id !== document.id)];
    } else if (store && action === "videocall") {
      const link = text(input.link, "화상회의 링크", 2000, true);
      if (link) {
        if (!URL.canParse(link)) fail("Google Meet 또는 Zoom 초대 링크를 입력해 주세요.");
        const url = new URL(link);
        const host = url.hostname;
        if (url.protocol !== "https:" || url.username || url.password || url.port ||
            !(host === "meet.google.com" || host === "zoom.us" || host.endsWith(".zoom.us") ||
              host === "zoom.com" || host.endsWith(".zoom.com")))
          fail("Google Meet 또는 Zoom 초대 링크를 입력해 주세요.");
      }
      team.videoCallLink = link;
    } else if (store && action === "reflection") {
      const reflection = text(input.reflection, "내 회고", 4000);
      team.reflections ||= {};
      team.reflections[me.id] = { text: reflection, updatedAt: new Date().toISOString() };
    } else if (store && action === "taskreview") {
      if (auth.kind !== "leader") fail("팀장만 검토 결과를 남길 수 있어요.", 403);
      const task = team.tasks.find((item) => item.id === input.id);
      if (!task || task.review?.status !== "pending") fail("검토를 요청한 할 일을 선택해 주세요.", 409);
      if (!["approved", "changes"].includes(input.status)) fail("검토 결과를 선택해 주세요.");
      task.review = {
        ...task.review, status: input.status,
        reviewedAt: new Date().toISOString(),
        note: text(input.note || "", "검토 의견", 2000, input.status === "approved"),
      };
      task.status = input.status === "approved" ? "done" : "doing";
      if (task.status === "done") task.completedAt = new Date().toISOString();
    } else if (action === "task") {
      if (input.id) {
        const task = team.tasks.find((t) => t.id === input.id);
        if (!task) fail("할 일을 찾을 수 없어요.", 404);
        if (auth.kind !== "leader" && task.assigneeId !== me.id)
          fail("내 할 일만 변경할 수 있어요.", 403);
        if (store && input.remove === true) {
          if (task.review?.status === "pending") fail("검토 중인 할 일은 검토를 마친 뒤 삭제해 주세요.", 409);
          team.tasks = team.tasks.filter((item) => item.id !== task.id);
          await save(team);
          return view(team, auth, accountId);
        }
        if (input.status) {
          if (store && input.status === "done" && (task.requiresDeliverable || ["pending", "changes"].includes(task.review?.status)))
            fail("결과물 검토를 먼저 마쳐 주세요.", 409);
          if (!["todo", "doing", "done"].includes(input.status))
            fail("올바른 상태를 선택해 주세요.");
          if (store && input.status === "done" && task.status !== "done")
            task.completedAt = new Date().toISOString();
          if (store && input.status !== "done") delete task.completedAt;
          task.status = input.status;
        }
        if (input.title !== undefined)
          task.title = text(input.title, "할 일", 150);
        if (store && input.description !== undefined)
          task.description = text(input.description, "할 일 설명", 2000, true);
        if (store && typeof input.requiresDeliverable === "boolean")
          task.requiresDeliverable = input.requiresDeliverable;
        if (input.date !== undefined) task.date = date(input.date);
        if (input.assigneeId !== undefined && auth.kind === "leader") {
          if (input.assigneeId !== task.assigneeId && !team.members.some((m) => m.id === input.assigneeId))
            fail("담당자를 확인해 주세요.");
          if (task.assigneeId !== input.assigneeId) task.assignedAt = new Date().toISOString();
          task.assigneeId = input.assigneeId;
        }
        if (task.status !== "done" && team.formerMembers?.some((member) => member.id === task.assigneeId))
          task.assigneeId = null;
      } else {
        if (team.tasks.length >= 200)
          fail("할 일을 200개까지 등록할 수 있어요.");
        const assigneeId = input.assigneeId || me.id;
        if (auth.kind !== "leader" && assigneeId !== me.id)
          fail("내 할 일만 추가할 수 있어요.", 403);
        if (!team.members.some((m) => m.id === assigneeId))
          fail("담당자를 확인해 주세요.");
        team.tasks.push({
          id: id(),
          title: text(input.title, "할 일", 150),
          ...(store ? {
            description: text(input.description || "", "할 일 설명", 2000, true),
            requiresDeliverable: input.requiresDeliverable === true,
          } : {}),
          date: date(input.date),
          category: "직접 추가",
          assigneeId,
          assignedAt: new Date().toISOString(),
          status: "todo",
        });
      }
    } else if (store && (action === "activityupdate" || action === "activityremove")) {
      const activity = team.activities.find(({ id }) => id === input.id);
      if (!activity) fail("활동 기록을 찾을 수 없어요.", 404);
      if (activity.authorId !== me.id) fail("내 활동 기록만 변경할 수 있어요.", 403);
      if (team.finish?.activityId === activity.id || team.tasks.some((task) => task.review?.activityId === activity.id))
        fail("최종 결과물이나 검토에 연결된 기록은 변경할 수 없어요.", 409);
      if (action === "activityremove") {
        team.activities = team.activities.filter(({ id }) => id !== activity.id);
        await save(team);
        if (activity.attachment) await store.removeAttachment?.(activity.attachment.path);
        return view(team, auth, accountId);
      }
      activity.title = text(input.title, "활동 제목", 150);
      activity.content = text(input.content, "활동 내용", 10000);
      activity.updatedAt = new Date().toISOString();
    } else if (action === "activity") {
      const linkedTask = store && input.linkedTaskId
        ? team.tasks.find((item) => item.id === input.linkedTaskId)
        : null;
      if (store && input.linkedTaskId && !linkedTask) fail("연결할 할 일을 찾을 수 없어요.", 404);
      const resultTask = store && input.taskId
        ? team.tasks.find((item) => item.id === input.taskId)
        : null;
      if (store && input.taskId) {
        if (!resultTask) fail("할 일을 찾을 수 없어요.", 404);
        if (auth.kind !== "leader" && resultTask.assigneeId !== me.id)
          fail("내가 맡은 할 일에만 결과물을 올릴 수 있어요.", 403);
        if (!attachment) fail("검토받을 파일을 첨부해 주세요.");
        if (resultTask.review?.status === "pending") fail("이미 검토를 요청한 할 일이에요.", 409);
        if (resultTask.status === "done") fail("완료된 할 일은 다시 연 뒤 제출해 주세요.", 409);
      }
      const link = text(input.link || "", "자료 링크", 2000, true);
      if (link) {
        try {
          const url = new URL(link);
          if (!["http:", "https:"].includes(url.protocol))
            fail("http 또는 https 링크를 입력해 주세요.");
        } catch {
          fail("올바른 자료 링크를 입력해 주세요.");
        }
      }
      const activityId = id();
      team.activities.unshift({
        id: activityId,
        authorId: me.id,
        authorName: me.name,
        title: text(input.title, "활동 제목", 150),
        content: text(input.content, "활동 내용", 10000),
        link,
        ...(attachment ? { attachment } : {}),
        ...((resultTask || linkedTask) ? {
          taskId: (resultTask || linkedTask).id,
          taskTitle: (resultTask || linkedTask).title,
        } : {}),
        createdAt: new Date().toISOString(),
      });
      if (resultTask) {
        resultTask.review = { status: "pending", activityId, requestedAt: new Date().toISOString() };
        resultTask.status = "doing";
      }
    } else if (action === "profile") {
      if (!store || !departmentOnly) me.name = text(input.name, "이름", 40);
      if (store && input.department !== undefined) me.department = text(input.department, "학과", 60, true);
      if (!store || input.role !== undefined) me.role = text(input.role, "역할", 100);
      if (!store) me.deadline = date(input.deadline);
    } else if (store && action === "meeting") {
      const selected = date(input.date);
      const dates = meetingDates(team);
      setMeetings(team, input.remove === true ? dates.filter((item) => item !== selected) : [...dates, selected]);
    } else if (action === "schedule") {
      if (!store && auth.kind !== "leader")
        fail("팀장만 팀 일정을 변경할 수 있어요.", 403);
      if (input.deadline !== undefined || !store) {
        if (auth.kind !== "leader" && input.deadline !== team.deadline)
          fail("팀장과 열람 권한을 받은 교수님만 최종 제출일을 변경할 수 있어요.", 403);
        team.deadline = date(input.deadline);
      }
      if (store) {
        if (input.meeting !== undefined) {
          const next = input.meeting ? date(input.meeting) : "";
          const previous = input.previousMeeting === undefined ? team.meeting :
            input.previousMeeting ? date(input.previousMeeting) : "";
          const dates = meetingDates(team).filter((item) => item !== previous);
          setMeetings(team, next ? [...dates, next] : dates);
        }
      } else {
        team.meeting = input.meeting ? date(input.meeting) : "";
      }
    } else if (action === "evaluation" || (store && action === "selfassessment")) {
      if (store && !team.finalizedAt) fail("프로젝트 마무리가 확정되면 평가할 수 있어요.", 409);
      if (store && Date.now() >= Date.parse(team.evaluationSchedule?.deadlineAt))
        fail("상호 평가 제출이 마감됐어요.", 409);
      const scores = input.scores;
      if (
        !Array.isArray(scores) ||
        (scores.length !== 3 && (!store || scores.length !== 5)) ||
        scores.some((n) => !Number.isInteger(n) || n < 1 || n > 5)
      )
        fail("각 항목을 1~5점으로 평가해 주세요.");
      if (action === "selfassessment") {
        const comment = text(input.comment, "내 기여에 대한 회고", 2000);
        team.selfAssessments ||= {};
        team.selfAssessments[me.id] = { scores, comment };
        await save(team);
        return view(team, auth, accountId);
      }
      if (store && !team.selfAssessments?.[me.id])
        fail("동료 평가를 작성하기 전에 자기평가를 제출해 주세요.", 409);
      const target = team.members.find(
        (m) => m.id === input.targetId && m.id !== me.id,
      );
      if (!target) fail("평가할 팀원을 선택해 주세요.");
      const evaluation = {
        id: id(),
        targetId: target.id,
        targetName: target.name,
        authorId: me.id,
        authorName: me.name,
        scores,
        comment: text(input.comment || "", "의견", 2000, true),
        ...(store ? { privateComment: text(input.privateComment || "", "교수님에게만 전달할 의견", 2000, true) } : {}),
        createdAt: new Date().toISOString(),
      };
      team.evaluations = team.evaluations.filter(
        (e) => !(e.targetId === target.id && e.authorId === me.id),
      );
      team.evaluations.push(evaluation);
    } else fail("요청을 찾을 수 없어요.", 404);
    await save(team);
    return view(team, auth, accountId);
  }

  return api;
}

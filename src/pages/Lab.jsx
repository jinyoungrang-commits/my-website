import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ImagePlus,
  Users,
  GraduationCap,
  ArrowLeft,
  Check,
} from "lucide-react";
import {
  Footer,
  Arrow,
  Field,
  Consent,
  ErrorText,
  useUI,
} from "../main";
import { request, remember, savedRooms, sampleTasks, localDate, daysUntil } from "../api";
import { IS_BROWSER_DEMO, IS_HOSTED } from "../config";
import { rolePreferences } from "../../shared/team-roles.mjs";

export function Lab() {
  const navigate = useNavigate();
  const { notify } = useUI();
  const [leavingId, setLeavingId] = useState("");
  const [recoveryError, setRecoveryError] = useState("");
  const [recovering, setRecovering] = useState(false);
  const [image, setImage] = useState(null);
  const [imageError, setImageError] = useState("");
  const [rooms, setRooms] = useState(() => IS_BROWSER_DEMO ? savedRooms() : []);
  const [roomsError, setRoomsError] = useState("");
  const mine = IS_HOSTED;
  const [roomsLoading, setRoomsLoading] = useState(IS_HOSTED);
  const [roomsAttempt, setRoomsAttempt] = useState(0);
  useEffect(() => {
    if (IS_BROWSER_DEMO) return;
    let cancelled = false;
    setRoomsLoading(true);
    setRoomsError("");
    request("/api/teams")
      .then((result) => { if (!cancelled) setRooms(result.rooms); })
      .catch((error) => { if (!cancelled) setRoomsError(error.message); })
      .finally(() => { if (!cancelled) setRoomsLoading(false); });
    return () => { cancelled = true; };
  }, [roomsAttempt]);
  function pickImage(e) {
    const file = e.target.files?.[0];
    if (image) URL.revokeObjectURL(image.url);
    setImage(null);
    setImageError("");
    if (!file) return;
    if (
      !["image/png", "image/jpeg"].includes(file.type) ||
      file.size > 4 * 1024 * 1024
    ) {
      setImageError("PNG 또는 JPG 이미지를 4MB 이하로 선택해 주세요.");
      e.target.value = "";
      return;
    }
    setImage({ name: file.name, url: URL.createObjectURL(file) });
  }
  function roomLinks(items) {
    return items.map((room) => {
      const days = room.deadline ? daysUntil(room.deadline) : null;
      return <div className="recent-room-row" key={room.id}>
        <Link className="recent-room" to={`/lab/team/${room.id}`}>
          <span>{room.name}<small>
            {room.kind === "professor" ? "교수님" : room.kind === "leader" ? "팀장" : "팀원"}
            {days !== null && !room.finalizedAt && ` · ${days === 0 ? "오늘 마감" : days > 0 ? `D-${days}` : `D+${-days}`}`}
            {mine && !room.finalizedAt && room.kind !== "professor" && ` · 남은 내 할 일 ${room.remainingTasks ?? 0}개`}
            {room.unread?.length > 0 && <strong className="tab-count">새 소식</strong>}
          </small></span><Arrow />
        </Link>
        {mine && room.kind !== "leader" && <button type="button" className="text-button"
          aria-label={`${room.name} 팀방 나가기`} disabled={Boolean(leavingId)} onClick={async () => {
            if (!window.confirm(`'${room.name}' 팀방에서 나갈까요? 이미 남긴 기록은 팀방에 보관돼요.`)) return;
            setLeavingId(room.id);
            try {
              await request(`/api/teams/${room.id}/leave`, {});
              setRooms((current) => current.filter(({ id }) => id !== room.id));
              notify("팀방에서 나왔어요.");
            } catch (error) { notify(error.message); }
            finally { setLeavingId(""); }
          }}>{leavingId === room.id ? "나가는 중…" : "나가기"}</button>}
      </div>;
    });
  }
  return (
    <>
      <main className="narrow page-main lab-home">
        {!mine && <span className="pill lime eyebrow-pill">DAGACHI LAB</span>}
        <h1 className={mine ? "rooms-page-title" : undefined}>{mine ? "내 팀방" : "새 팀플을 시작해요."}</h1>
        {!mine && <p className="intro">
          팀 이름과 프로젝트 주제만 정하면 바로 초대할 수 있어요.
        </p>}
        <div className="action-row">
          <Link to="/lab/new" className="button lime">
            새 팀 만들기 <Arrow />
          </Link>
          <Link to="/lab/join" className="button outline">
            초대 코드로 참여 <Users size={19} />
          </Link>
        </div>
        {mine && roomsLoading && <p role="status">참여한 팀방을 불러오는 중이에요…</p>}
        {roomsError && (
          <div className="notice">
            <ErrorText>팀방 목록을 불러오지 못했어요.</ErrorText>
            <button className="button small outline" onClick={() => setRoomsAttempt((attempt) => attempt + 1)}>
              다시 불러오기
            </button>
          </div>
        )}
        {mine && !roomsLoading && !roomsError && !rooms.length && (
          <p className="notice">아직 참여한 팀방이 없어요. 새 팀을 만들거나 초대 코드로 참여해 보세요.</p>
        )}
        {rooms.length > 0 && (
          <section className="recent-rooms">
            <h2>참여한 팀방</h2>
            {roomLinks(rooms.filter((room) => !room.finalizedAt))}
            {rooms.some((room) => room.finalizedAt) && <details className="disclosure">
              <summary>마무리한 팀방{rooms.some((room) => room.finalizedAt && room.unread?.length > 0) &&
                <small className="tab-count">새 소식</small>}</summary>
              {roomLinks(rooms.filter((room) => room.finalizedAt))}
            </details>}
          </section>
        )}
        {mine && <details className="disclosure">
          <summary>팀장 권한 복구</summary>
          <form className="stack-form" onSubmit={async (event) => {
            event.preventDefault();
            const values = Object.fromEntries(new FormData(event.currentTarget));
            setRecovering(true);
            setRecoveryError("");
            try {
              const { id } = await request("/api/recover", values);
              navigate(`/lab/team/${id}`);
            } catch (error) { setRecoveryError(error.message); }
            finally { setRecovering(false); }
          }}>
            <Field label="미리 발급받은 팀장 복구 코드"><input name="code" required maxLength={50} /></Field>
            <ErrorText>{recoveryError}</ErrorText>
            <button className="button small outline" disabled={recovering}>팀장 권한 복구하기</button>
          </form>
        </details>}
        {!IS_HOSTED && <>
          <aside className="notice">
            <strong>나침반으로 계획부터 잡고 싶나요?</strong>
            <p>
              과제 내용을 넣으면 문헌·사례조사, 기획/분석, 발표자료의 권장 순서를
              먼저 볼 수 있어요.
            </p>
          </aside>
          <h2 className="subheading">과제 내용으로 권장 일정 미리보기</h2>
          <div className="upload-box">
            <ImagePlus size={32} />
            <strong>과제 공지 이미지 선택</strong>
            <p>LMS 공지 캡처 · PNG, JPG · 4MB 이하</p>
            <input
              aria-label="과제 공지 이미지"
              type="file"
              accept="image/png,image/jpeg"
              onChange={pickImage}
            />
            {image && (
              <img className="upload-preview" src={image.url} alt={image.name} />
            )}
          </div>
          <ErrorText>{imageError}</ErrorText>
          <Field label="또는 과제 설명 붙여넣기">
            <textarea
              placeholder="교수님의 과제 설명을 그대로 붙여넣으세요."
              maxLength={10000}
            />
          </Field>
          <p className="helper">
            실제 이미지·텍스트 분석은 AI 연결 준비 중이에요. 지금 선택한 자료는
            분석 서버로 전송되지 않습니다.
          </p>
          <button className="button lime" disabled>
            내 과제 분석 · 준비 중
          </button>
          <aside className="example-box">
            <small>지금 바로 체험하기</small>
            <p>
              4인 1조로 브랜드를 선정하고,
              <br />
              시장·타깃 분석과 마케팅 전략을 발표하는 과제예요.
            </p>
            <Link to="/lab/plan" className="button lime">
              예시 과제로 체험하기 <Arrow />
            </Link>
          </aside>
          <Link className="join-bottom" to="/lab/join">
            이미 초대받았나요? 코드로 참여 <Users size={18} />
          </Link>
        </>}
      </main>
      <Footer />
    </>
  );
}

export function PlanList() {
  return (
    <div className="plan-list">
      {[1, 2, 3].map((week) => (
        <section className="card week-card" key={week}>
          <p>{week}주차</p>
          {sampleTasks
            .filter((t) => t.week === week)
            .map((task) => (
              <div className="plan-task" key={task.title}>
                <Check size={18} />
                <strong>{task.title}</strong>
                <span>{task.date.slice(5)}</span>
              </div>
            ))}
        </section>
      ))}
    </div>
  );
}
export function Plan() {
  const [formOpen, setFormOpen] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deadline, setDeadline] = useState("2026-11-06");
  const navigate = useNavigate();
  async function create(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const result = await request("/api/teams", {
        name: "마케팅관리 팀플",
        topic: "브랜드의 시장·타깃을 분석하고 마케팅 전략 발표하기",
        deadline,
        size: 4,
        memberName: form.get("memberName"),
        example: true,
        consent,
      });
      remember(result);
      navigate(`/lab/team/${result.team.id}${IS_HOSTED ? "?tab=invite" : ""}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <main className="narrow page-main plan-page">
        <Link className="back-link" to="/lab">
          <ArrowLeft size={18} /> 과제 넣기
        </Link>
        <p className="helper plan-label">
          예시 과제 체험 · 실제 공지 분석 아님
        </p>
        <h1>
          4명이면 이렇게
          <br />
          진행하는 걸 추천해요.
        </h1>
        <p className="plan-meta">마케팅관리 팀플 · {deadline} 마감</p>
        <p className="intro small-intro">
          브랜드의 시장·타깃을 분석하고 마케팅 전략 발표하기
        </p>
        <PlanList />
        <details className="disclosure">
          <summary>과제 요구사항 · 마감일 조정</summary>
          <p className="muted">
            4인 1조로 브랜드를 선정하고, 시장조사·경쟁사 분석·타깃 정의를
            바탕으로 마케팅 전략을 발표합니다.
          </p>
          <Field label="프로젝트 마감">
            <input
              type="date"
              value={deadline}
              required
              onChange={(e) => setDeadline(e.target.value)}
            />
          </Field>
          <p className="helper">
            위 표는 캡처의 예시 일정입니다. 팀방 생성 시 선택한 마감일을
            기준으로 일정을 조정합니다.
          </p>
        </details>
        {!formOpen ? (
          <button className="button lime" onClick={() => setFormOpen(true)}>
            팀원 초대하고 시작하기 <Arrow />
          </button>
        ) : (
          <form className="card stack-form invite-form" onSubmit={create}>
            <Field label="팀원에게 보일 내 이름">
              <input
                name="memberName"
                required
                maxLength={40}
                placeholder="예: 김나나"
                autoComplete="name"
              />
            </Field>
            <Consent short checked={consent} onChange={setConsent} />
            <ErrorText>{error}</ErrorText>
            <button className="button lime" disabled={!consent || busy}>
              {busy ? "팀방 만드는 중…" : "이 플랜으로 초대하기"}
            </button>
          </form>
        )}
      </main>
      <Footer />
    </>
  );
}

function InitialTeamMemberFields() {
  const [selected, setSelected] = useState([]);
  return <>
    <Field label="학과 (선택)" hint="같은 팀방의 팀원과 승인된 교수님이 볼 수 있어요.">
      <input name="department" maxLength={60} placeholder="예: 경영학과" />
    </Field>
    <fieldset className="onboarding-preferences">
      <legend>선호 역할 (선택, 최대 2개)</legend>
      <div className="preferences">
        {rolePreferences.map((role) => (
          <label key={role} className={`preference${selected.includes(role) ? " chosen" : ""}`}>
            <input type="checkbox" name="preferences" value={role} checked={selected.includes(role)}
              disabled={selected.length >= 2 && !selected.includes(role)}
              onChange={(event) => setSelected(event.target.checked ? [...selected, role] : selected.filter((item) => item !== role))} />
            {role}
          </label>
        ))}
      </div>
    </fieldset>
  </>;
}

export function NewTeam() {
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  async function create(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const values = Object.fromEntries(form);
    setBusy(true);
    setError("");
    try {
      const result = await request("/api/teams", {
        ...values,
        ...(IS_HOSTED ? { preferences: form.getAll("preferences") } : {}),
        consent,
        size: Number(values.size),
      });
      remember(result);
      navigate(`/lab/team/${result.team.id}${IS_HOSTED ? "?tab=invite" : ""}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <main className="narrow page-main">
        <Link className="back-link" to="/lab">
          <ArrowLeft size={18} /> {IS_HOSTED ? "팀방 목록" : "실험실 홈"}
        </Link>
        <span className="pill lime eyebrow-pill">NEW TEAM</span>
        <h1>
          우리의 팀플,
          <br />
          여기서 시작해요.
        </h1>
        <p className="intro">팀방을 만들고, 함께할 팀원을 초대해 보세요.</p>
        <form className="card stack-form" onSubmit={create}>
          <p className="helper">{IS_HOSTED ? "선택 항목은 비워도 돼요." : "아래 항목은 모두 필수예요."}</p>
          <Field label="팀 이름">
            <input
              name="name"
              required
              maxLength={80}
              placeholder="예: 마케팅관리 3조"
            />
          </Field>
          <Field label="프로젝트 주제">
            <textarea
              name="topic"
              required
              maxLength={500}
              placeholder="어떤 프로젝트를 함께하나요?"
            />
          </Field>
          <div className="form-grid">
            <Field label="프로젝트 마감">
              <input
                type="date"
                name="deadline"
                required
                defaultValue={localDate()}
              />
            </Field>
            <Field label="팀 인원">
              <input
                type="number"
                name="size"
                min="1"
                max="20"
                defaultValue="4"
                required
              />
            </Field>
          </div>
          <Field label="팀원에게 보일 내 이름">
            <input
              name="memberName"
              required
              maxLength={40}
              placeholder="내 이름"
              autoComplete="name"
            />
          </Field>
          {IS_HOSTED && <InitialTeamMemberFields />}
          <Consent checked={consent} onChange={setConsent} />
          <ErrorText>{error}</ErrorText>
          <button className="button lime" disabled={!consent || busy}>
            {busy ? "팀방 만드는 중…" : "새 팀 만들기"} <Arrow />
          </button>
        </form>
      </main>
      <Footer />
    </>
  );
}

export function Join() {
  const [params] = useSearchParams();
  const { account } = useUI();
  const inviteCode = (params.get("code") || "").trim().toUpperCase();
  const [kind, setKind] = useState(
    inviteCode.startsWith("P-") ? "professor" : "member",
  );
  const [code, setCode] = useState(inviteCode);
  const [verification, setVerification] = useState("");
  const [pendingCode, setPendingCode] = useState("");
  const [checkedInvite, setCheckedInvite] = useState("");
  useEffect(() => {
    setCode(inviteCode);
    setKind(inviteCode.startsWith("P-") ? "professor" : "member");
    setError("");
    setVerification("");
    setPendingCode("");
  }, [inviteCode]);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const professor = kind === "professor";
  useEffect(() => {
    const codeToCheck = pendingCode || inviteCode;
    if (!IS_HOSTED || !/^[MP]-[A-Z0-9]+$/.test(codeToCheck)) return;
    let active = true;
    let timer;
    let waitingForApproval = Boolean(pendingCode);
    async function check() {
      try {
        const result = await request("/api/join", { code: codeToCheck, checkOnly: true });
        if (!active) return;
        if (result.team) {
          navigate(`/lab/team/${result.team.id}`, { replace: true });
        } else if (result.pending) {
          waitingForApproval = true;
          setVerification(result.verification);
          timer = setTimeout(check, 5000);
        }
      } catch (err) {
        if (active) {
          if (err.status === 403 || err.status === 404) {
            setVerification("");
            setError(err.message);
          } else if (waitingForApproval) {
            timer = setTimeout(check, 5000);
          }
        }
      } finally {
        if (active) setCheckedInvite(codeToCheck);
      }
    }
    check();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [inviteCode, pendingCode, navigate]);
  async function join(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setVerification("");
    const form = new FormData(e.currentTarget);
    const name = form.get("name");
    try {
      const cleanedCode = code.trim().toUpperCase();
      if (!cleanedCode.startsWith(professor ? "P-" : "M-"))
        throw new Error(
          professor
            ? "교수님용 초대 코드(P-)를 입력해 주세요."
            : "팀원용 초대 코드(M-)를 입력해 주세요.",
        );
      const result = await request("/api/join", {
        code: cleanedCode, name, consent,
        ...(IS_HOSTED && !professor ? { department: form.get("department"), preferences: form.getAll("preferences") } : {}),
      });
      if (result.pending) {
        setVerification(result.verification);
        setPendingCode(cleanedCode);
        return;
      }
      remember(result);
      navigate(`/lab/team/${result.team.id}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  if (IS_HOSTED && /^[MP]-[A-Z0-9]+$/.test(inviteCode) && checkedInvite !== inviteCode && !pendingCode) {
    return <main className="content-width page-main" role="status">팀방 참여 여부를 확인하고 있어요…</main>;
  }
  return (
    <>
      <main className="join-page content-width page-main">
        <div className="join-intro">
          <h1>초대받은 팀방에 입장하기</h1>
          <aside className="notice">
            <strong>
              {IS_BROWSER_DEMO
                ? "팀방 기록은 이 브라우저에 저장돼요."
                : "다른 기기에서도 팀원과 함께 쓸 수 있어요."}
            </strong>
            <p>
              {IS_BROWSER_DEMO
                ? "이 주소에서는 팀방을 만든 브라우저의 일반 창에서만 초대 코드를 사용할 수 있어요. 다른 브라우저나 기기에서 팀방을 공유하려면 서버판 주소에서 팀방을 만들고 새 초대 링크를 보내 주세요."
                : "팀방 기록은 서버에 저장되어 참여한 팀원과 공유됩니다. 다른 기기에서 로그인해도 참여한 팀방을 다시 열 수 있어요."}
            </p>
          </aside>
        </div>
        <div className="join-choice" role="group" aria-label="참여 유형">
          {[
            [
              "member",
              Users,
              "팀원으로 참여하기",
              "초대 코드와 팀방에서 사용할 이름을 입력해요.",
            ],
            [
              "professor",
              GraduationCap,
              "교수님으로 열람하기",
              "교수님용 초대로 활동 기록과 상호 평가 결과를 확인해요.",
            ],
          ].map(([value, Icon, title, copy]) => (
            <button
              key={value}
              className={`card choice-card ${kind === value ? "selected" : ""}`}
              aria-pressed={kind === value}
              onClick={() => {
                setKind(value);
                setError("");
              }}
            >
              <div>
                <Icon size={20} />
              </div>
              <h2>{title}</h2>
              <p>{copy}</p>
              <Arrow />
            </button>
          ))}
        </div>
        {verification ? <section className="card stack-form join-form" role="status">
          <h2>교수님 열람 승인 대기 중</h2>
          <p>확인 번호 <strong>{verification}</strong>를 팀장에게 알려주세요. 승인되면 팀방이 자동으로 열려요.</p>
        </section> : <form className="card stack-form join-form" onSubmit={join}>
          <h2>
            {professor ? "교수님으로 팀방 열람하기" : "우리 팀에 합류하기"}
          </h2>
          {IS_HOSTED && <Link className="underlined" to="/lab?view=mine">이미 참여했어요 · 내 팀방 열기</Link>}
          {IS_HOSTED && account?.guest && inviteCode && <Link className="underlined" to="/login"
            state={{ returnTo: `/lab/join?${params.toString()}` }}>기존 계정으로 로그인</Link>}
          <Field
            label={
              professor ? "교수님용 초대 코드 (P-) · 필수" : "팀원용 초대 코드 (M-) · 필수"
            }
          >
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              maxLength={50}
              autoCapitalize="characters"
              placeholder={professor ? "P-..." : "M-..."}
            />
          </Field>
          {(!professor || IS_HOSTED) && (
            <Field label={professor ? "교수님 이름 · 필수" : "내 이름 · 필수"}>
              <input
                name="name"
                className="name-input"
                required
                maxLength={40}
                placeholder={professor ? "팀장이 열람 요청을 확인할 이름" : "팀원들에게 보일 이름"}
                autoComplete="name"
              />
            </Field>
          )}
          {IS_HOSTED && !professor && <InitialTeamMemberFields />}
          {!professor && <Consent checked={consent} onChange={setConsent} />}
          <ErrorText>{error}</ErrorText>
          <button
            className="button lime"
            disabled={busy || !code || (!professor && !consent)}
          >
            {busy ? "입장 중…" : professor ? (IS_HOSTED ? "열람 요청·확인" : "팀방 열람하기") : "팀방 입장하기"}{" "}
            <Arrow />
          </button>
        </form>}
      </main>
      <Footer />
    </>
  );
}

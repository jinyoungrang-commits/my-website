import React, { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  RefreshCw,
  Check,
  Plus,
  CalendarDays,
  Compass,
  NotebookPen,
  Users,
  Copy,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  LoaderCircle,
} from "lucide-react";
import { Footer, Arrow, Field, Empty, ErrorText, useUI } from "../main";
import { request, tokenFor, daysUntil, localDate, downloadAttachment } from "../api";
import { IS_BROWSER_DEMO, IS_HOSTED, inviteUrl, logoUrl } from "../config";
import { unreadTopics } from "../../shared/team-news.mjs";
import { completedTaskTime, meetingDates, nextMeetingDate } from "../../shared/team-schedule.mjs";

const tabs = [
  ["members", "팀원과 역할"],
  ["today", "오늘 우리 팀"],
  ["activity", "활동 기록"],
  ...(IS_HOSTED ? [["workspace", "공동 작업"], ["finish", "프로젝트 마무리"]] : []),
  ["reviews", "상호 평가"],
  ...(IS_HOSTED ? [["feedback", "교수님 피드백"]] : []),
  ["invite", "초대"],
];
export function Team() {
  const { teamId } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = tabs.some((t) => t[0] === params.get("tab"))
    ? params.get("tab")
    : "today";
  const [team, setTeam] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inMutation = useRef(false);
  const { notify } = useUI();
  const token = IS_BROWSER_DEMO ? tokenFor(teamId) : undefined;
  async function load() {
    if (IS_BROWSER_DEMO && !token) {
      setError(
        "이 브라우저에서는 아직 참여하지 않은 팀방이에요. 초대 코드로 입장해 주세요.",
      );
      return;
    }
    try {
      const next = await request(`/api/teams/${teamId}`, undefined, token);
      if (!inMutation.current) {
        setTeam(next);
        setError("");
      }
    } catch (err) {
      setError(err.message);
      if (err.status === 401 || err.status === 403) setTeam(null);
    }
  }
  useEffect(() => {
    setTeam(null);
    load();
    const interval = setInterval(() => {
      if (!document.hidden && !inMutation.current) load();
    }, 8000);
    return () => clearInterval(interval);
  }, [teamId, token]);
  async function mutate(action, data, message) {
    inMutation.current = true;
    setBusy(true);
    try {
      const result = await request(
        `/api/teams/${teamId}/${action}`,
        data,
        token,
      );
      setTeam((current) => ({ ...result, newsSeen: current?.newsSeen }));
      setError("");
      if (message) notify(message);
      return result;
    } catch (err) {
      notify(err.message);
      return null;
    } finally {
      inMutation.current = false;
      setBusy(false);
    }
  }
  const through = team?.id === teamId ? team.news?.[tab] : undefined;
  const seen = team?.newsSeen?.[tab];
  useEffect(() => {
    if (!IS_HOSTED || !through || (seen && seen >= through)) return;
    let active = true;
    let pending = false;
    function markVisible() {
      if (document.hidden || pending) return;
      pending = true;
      request(`/api/teams/${teamId}/readnews`, { topic: tab, through })
        .then(() => {
          if (!active) return;
          setTeam((current) => current?.id === teamId ? {
            ...current,
            newsSeen: { ...current.newsSeen, [tab]: through },
          } : current);
        })
        .catch(() => {})
        .finally(() => { pending = false; });
    }
    markVisible();
    document.addEventListener("visibilitychange", markVisible);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", markVisible);
    };
  }, [teamId, tab, through, seen]);
  const me = team?.members.find((m) => m.id === team.viewer.memberId);
  const readonly = team?.viewer.kind === "professor";
  const leader = team?.viewer.kind === "leader";
  const visibleTabs = tabs.filter(([key]) => key !== "invite" || (IS_HOSTED ? leader : !readonly));
  const unread = unreadTopics(team?.news, team?.newsSeen);
  const pendingRequests = leader ? team?.professorRequests?.filter(({ status }) => status === "pending").length ?? 0 : 0;
  const pendingReviews = leader ? team?.tasks.filter(({ review }) => review?.status === "pending").length ?? 0 : 0;
  const feedbackCount = team?.feedback?.length ?? 0;
  const shared = {
    team,
    me,
    readonly,
    leader,
    mutate,
    busy,
    changeTab: (value) => setParams({ tab: value }),
  };
  const recordView = team?.finalizedAt ? { ...shared, readonly: true, leader: false } : shared;
  return (
    <>
      <main className="team-page content-width">
        <div className="team-toolbar">
          <Link className="back-link" to={IS_HOSTED ? "/lab?view=mine" : "/lab"}>
            <ArrowLeft size={18} /> {IS_HOSTED ? "내 팀방" : "실험실 홈"}
          </Link>
          <button
            className="button small outline"
            disabled={busy}
            onClick={async () => {
              await load();
            }}
          >
            <RefreshCw size={18} /> 새로고침
          </button>
        </div>
        <nav className={`team-tabs${IS_HOSTED ? " team-tabs-compact" : ""}`} aria-label="팀방 메뉴">
          {visibleTabs
            .map(([value, label]) => (
              <button
                key={value}
                className={tab === value ? "active" : ""}
                aria-current={tab === value ? "page" : undefined}
                onClick={() => setParams({ tab: value })}
              >
                {label}{unread.includes(value) && <small className="tab-count">새 소식</small>}
                {value === "today" && pendingReviews > 0 && <small className="tab-count" aria-label={`검토 대기 ${pendingReviews}건`}>{pendingReviews}</small>}
                {value === "invite" && pendingRequests > 0 && <small className="tab-count">{pendingRequests}</small>}
                {value === "feedback" && feedbackCount > 0 && <small className="tab-count">{feedbackCount}</small>}
              </button>
            ))}
        </nav>
        {readonly && (
          <p className="readonly-banner">
            교수님으로 참여 중이에요. 팀의 진행 상황과 상호 평가를 확인할 수 있어요.
            {IS_HOSTED && " 교수님 피드백 탭에서 팀에 의견을 남길 수 있어요."}
          </p>
        )}
        {error && (
          <div className="card room-error">
            <ErrorText>{error}</ErrorText>
            <Link to="/lab/join" className="button lime">
              초대 코드로 참여
            </Link>
          </div>
        )}
        {!team && !error && (
          <div className="loading" role="status">
            <LoaderCircle className="spin" /> 팀방을 불러오고 있어요.
          </div>
        )}
        {team && (
          <div className="tab-content" key={`${teamId}-${tab}`}>
            {team.finalizedAt && <p className="readonly-banner">프로젝트 마무리가 확정되어 팀 기록을 수정할 수 없어요.</p>}
            {tab === "today" && (IS_HOSTED ? <TodayDashboard {...recordView} /> : <Today {...shared} />)}
            {tab === "activity" && <Activity {...recordView} />}
            {tab === "members" && <Members {...shared} />}
            {tab === "workspace" && <TeamWorkspace {...recordView} />}
            {tab === "reviews" && <Reviews {...shared} />}
            {tab === "feedback" && <ProfessorFeedback {...shared} />}
            {tab === "finish" && <ProjectFinish {...shared} />}
            {tab === "invite" &&
              (leader ? (
                <Invites {...shared} />
              ) : (
                <div className="card">
                  <h2>팀원 초대</h2>
                  <p className="muted">
                    팀장에게 초대 코드 또는 초대 링크를 요청해 주세요.
                  </p>
                </div>
              ))}
          </div>
        )}
      </main>
      <Footer />
    </>
  );
}

const documentTemplates = [
  { title: "회의록", description: "논의한 내용과 결정 사항을 정리해요.",
    blocks: [["heading", "논의할 내용"], ["text"], ["heading", "결정한 내용"], ["text"],
      ["heading", "다음 할 일"], ["check", "담당자와 마감일 정하기"]] },
  { title: "자료 조사", description: "출처와 핵심 내용을 한곳에 모아요.",
    blocks: [["heading", "조사 질문"], ["text"], ["heading", "참고 자료와 출처"], ["text"],
      ["heading", "핵심 내용"], ["text"], ["check", "출처 다시 확인하기"]] },
  { title: "발표 준비", description: "발표 흐름과 준비할 일을 나눠요.",
    blocks: [["heading", "핵심 메시지"], ["text"], ["heading", "발표 순서"], ["text"],
      ["heading", "발표 전 확인"], ["check", "슬라이드 최종 확인"], ["check", "리허설 진행"]] },
  { title: "빈 문서", description: "필요한 블록을 직접 골라요.", blocks: [["text"]] },
];
const blockLabels = { heading: "소제목", text: "메모", check: "체크리스트" };
const newBlock = (type, text = "", checked = false) => ({ key: crypto.randomUUID(), type, text, checked });

function DocumentBody({ document }) {
  if (!document.blocks) return <p className="activity-content">{document.content || "문서에 아직 내용이 없어요."}</p>;
  return <div className="workspace-document-body">
    {document.blocks.map((block, index) => block.type === "heading" ? <h3 key={index}>{block.text}</h3> :
      block.type === "check" ? <p key={index} className="workspace-check">
        <span role="img" aria-label={block.checked ? "완료" : "미완료"}>{block.checked ? "☑" : "☐"}</span>{block.text}
      </p> : <p key={index} className="activity-content">{block.text}</p>)}
  </div>;
}

function DocumentBlocks({ blocks, setBlocks }) {
  const change = (key, fields) => setBlocks(blocks.map((block) => block.key === key ? { ...block, ...fields } : block));
  function move(index, direction) {
    const next = [...blocks];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    setBlocks(next);
  }
  return <div className="workspace-document-body">
    {blocks.map((block, index) => <div className="workspace-block" key={block.key}>
      <div className="workspace-block-header">
        <span>{blockLabels[block.type]}</span>
        <div className="workspace-block-actions">
          <button type="button" className="text-button" disabled={index === 0} aria-label={`${index + 1}번째 블록 위로`}
            onClick={() => move(index, -1)}>위로</button>
          <button type="button" className="text-button" disabled={index === blocks.length - 1} aria-label={`${index + 1}번째 블록 아래로`}
            onClick={() => move(index, 1)}>아래로</button>
          <button type="button" className="text-button" disabled={blocks.length === 1} aria-label={`${index + 1}번째 블록 삭제`}
            onClick={() => setBlocks(blocks.filter(({ key }) => key !== block.key))}>삭제</button>
        </div>
      </div>
      {block.type === "text" ? <textarea rows={3} value={block.text} maxLength={6000} placeholder="내용을 적어 주세요"
        aria-label={`${index + 1}번째 메모`} onChange={(event) => change(block.key, { text: event.target.value })} />
        : <div className="workspace-block-input">
          {block.type === "check" && <input type="checkbox" checked={block.checked} aria-label={`${index + 1}번째 항목 완료`}
            onChange={(event) => change(block.key, { checked: event.target.checked })} />}
          <input value={block.text} maxLength={240} placeholder={block.type === "heading" ? "소제목을 적어 주세요" : "할 일을 적어 주세요"}
            aria-label={`${index + 1}번째 ${blockLabels[block.type]} 내용`} onChange={(event) => change(block.key, { text: event.target.value })} />
        </div>}
    </div>)}
    <div className="action-row compact" aria-label="문서 블록 추가">
      {Object.entries(blockLabels).map(([type, label]) => <button type="button" className="button small outline"
        disabled={blocks.length >= 40} key={type} onClick={() => setBlocks([...blocks, newBlock(type)])}>+ {label}</button>)}
    </div>
  </div>;
}

function TeamWorkspace({ team, readonly, busy, mutate }) {
  const documents = team.workDocuments ?? [];
  const [selected, setSelected] = useState(documents[0]?.id ?? "");
  const [draft, setDraft] = useState(null);
  const [pickingTemplate, setPickingTemplate] = useState(false);
  const [changingLink, setChangingLink] = useState(false);
  const current = documents.find(({ id }) => id === selected);
  const conflict = draft?.id && current && draft.version !== current.version;

  function select(id) {
    if (draft && !window.confirm("저장하지 않은 초안을 닫을까요?")) return;
    setDraft(null);
    setPickingTemplate(false);
    setSelected(id);
  }

  return <div className="stack-form">
    <section className="card stack-form">
      <h2>화상회의</h2>
      <div className="action-row">
        {team.videoCallLink && <a className="button lime" target="_blank" rel="noopener noreferrer"
          href={team.videoCallLink}>화상회의 입장</a>}
        {!readonly && <button type="button" className="button outline" aria-expanded={changingLink}
          onClick={() => setChangingLink(!changingLink)}>{team.videoCallLink ? "회의 링크 관리" : "회의 링크 등록"}</button>}
      </div>
      {!team.videoCallLink && <p>등록된 화상회의 링크가 없어요.</p>}
      {!readonly && changingLink && <form className="stack-form" key={team.videoCallLink} onSubmit={async (event) => {
        event.preventDefault();
        const link = new FormData(event.currentTarget).get("link");
        if (await mutate("videocall", { link }, "화상회의 링크를 저장했어요.")) setChangingLink(false);
      }}>
        <a className="underlined" href="https://meet.google.com/" target="_blank" rel="noopener noreferrer">Google Meet에서 회의 만들기</a>
        <Field label="Google Meet 또는 Zoom 초대 링크">
          <input name="link" type="url" maxLength={2000} required defaultValue={team.videoCallLink} placeholder="https://…" />
        </Field>
        <div className="action-row">
          <button className="button small outline" disabled={busy}>링크 저장</button>
          {team.videoCallLink && <button type="button" className="text-button" disabled={busy} onClick={async () => {
            if (await mutate("videocall", { link: "" }, "화상회의 링크를 지웠어요.")) setChangingLink(false);
          }}>링크 지우기</button>}
        </div>
      </form>}
    </section>
    <div className="two-columns workspace-layout">
      <section className="card stack-form">
        <h2>공동 문서</h2>
        {!readonly && <button type="button" className="button small outline" onClick={() => {
          if (draft && !window.confirm("저장하지 않은 초안을 닫을까요?")) return;
          setDraft(null);
          setPickingTemplate(true);
        }}>새 문서</button>}
        {documents.map((document) => <button type="button" className="button outline" key={document.id}
          aria-pressed={selected === document.id} onClick={() => select(document.id)}>{document.title}</button>)}
        {!documents.length && <p>아직 공동 문서가 없어요.</p>}
      </section>
      {pickingTemplate && !readonly && <section className="card stack-form">
        <h2>어떤 문서를 만들까요?</h2>
        <div className="workspace-templates">
          {documentTemplates.map((template) => <button type="button" key={template.title} onClick={() => {
            setDraft({ title: template.title === "빈 문서" ? "" : template.title,
              blocks: template.blocks.map(([type, text]) => newBlock(type, text)) });
            setPickingTemplate(false);
          }}><strong>{template.title}</strong><span>{template.description}</span></button>)}
        </div>
        <button type="button" className="text-button" onClick={() => setPickingTemplate(false)}>닫기</button>
      </section>}
      {(current || draft) && !pickingTemplate && <section className="card stack-form">
        {draft && !readonly ? <form className="stack-form" onSubmit={async (event) => {
          event.preventDefault();
          const result = await mutate("workdocument", { ...draft, blocks: draft.blocks.map(({ key, ...block }) => block) }, "공동 문서를 저장했어요.");
          if (result) {
            setSelected(result.workDocuments[0].id);
            setDraft(null);
          }
        }}>
          {conflict && <div className="notice" role="status">
            <p>다른 팀원이 먼저 저장했어요. 아래 초안을 복사한 뒤 최신 내용을 불러와 합쳐 주세요.</p>
            <details><summary>최신 문서 내용 보기</summary><DocumentBody document={current} /></details>
            <button type="button" className="button small outline" onClick={() => select(current.id)}>최신 내용 불러오기</button>
          </div>}
          <Field label="문서 제목"><input maxLength={100} required value={draft.title}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></Field>
          <DocumentBlocks blocks={draft.blocks} setBlocks={(blocks) => setDraft({ ...draft, blocks })} />
          <div className="action-row">
            <button className="button lime" disabled={busy || Boolean(conflict)}>저장</button>
            <button type="button" className="button outline" onClick={() => select(selected)}>편집 취소</button>
          </div>
        </form> : current && <>
          <h2>{current.title}</h2>
          <p className="helper">마지막 편집 · {current.updatedBy}</p>
          <DocumentBody document={current} />
          {!readonly && <button type="button" className="button outline" onClick={() => setDraft({
            id: current.id, title: current.title, version: current.version,
            blocks: (current.blocks ?? [{ type: "text", text: current.content }])
              .map(({ type, text, checked }) => newBlock(type, text, checked)),
          })}>문서 편집</button>}
        </>}
      </section>}
    </div>
  </div>;
}

function ProfessorFeedback({ team, readonly, busy, mutate }) {
  const feedback = team.feedback ?? [];
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const { target, content } = Object.fromEntries(new FormData(form));
    const [kind, id] = target.split(":");
    if (await mutate("feedback", { content, ...(id ? { [kind]: id } : {}) }, "피드백을 남겼어요.")) form.reset();
  }
  return (
    <div className="team-narrow">
      <section className="card stack-form">
        <h1 className="professor-feedback-title">교수님 피드백</h1>
        {readonly && <form className="stack-form" onSubmit={submit}>
          <Field label="피드백 대상">
            <select name="target">
              <option value="">팀 전체</option>
              <optgroup label="팀원">{team.members.map((member) => <option key={member.id} value={`memberId:${member.id}`}>{member.name}</option>)}</optgroup>
              <optgroup label="활동 기록">{team.activities.map((item) => <option key={item.id} value={`activityId:${item.id}`}>{item.title}</option>)}</optgroup>
            </select>
          </Field>
          <Field label="피드백 내용" hint="팀 전체에 남긴 피드백은 모두가 볼 수 있어요. 팀원이나 활동 기록을 선택하면 해당 학생과 교수님만 볼 수 있어요.">
            <textarea name="content" maxLength={2000} required rows={4} />
          </Field>
          <button className="button lime" disabled={busy}>피드백 남기기</button>
        </form>}
        {feedback.length === 0 && <p className="muted">아직 남겨진 피드백이 없어요.</p>}
        {[...feedback].reverse().map((item) => (
          <article key={item.id} className="notice">
            <strong>{item.authorName} 교수님</strong>{" "}
            <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleDateString("ko-KR")}</time>
            <p>대상 · {item.targetName || item.activityTitle || "팀 전체"}</p>
            <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.content}</p>
          </article>
        ))}
      </section>
    </div>
  );
}

function Guide() {
  return (
    <aside className="guide notice">
      <p className="guide-label">
        <Compass size={24} /> 나침반 · 규칙 기반 가이드
      </p>
      <h2>프로젝트의 추천 진행 방향</h2>
      <div className="guide-grid">
        {[
          [
            "문헌·사례조사",
            "핵심 개념과 유사 사례 3개를 먼저 모아요.",
            "전체 기간의 첫 25%",
          ],
          [
            "기획·데이터 분석",
            "가설과 판단 기준을 정하고 근거를 표로 정리해요.",
            "전체 기간의 25~60%",
          ],
          [
            "발표자료·리허설",
            "결론부터 슬라이드로 옮기고 최소 2일 전에 리허설해요.",
            "마감 2일 전까지",
          ],
        ].map(([title, copy, time]) => (
          <div key={title}>
            <h3>{title}</h3>
            <p>{copy}</p>
            <small>{time}</small>
          </div>
        ))}
      </div>
      <small>
        추천안을 참고해 팀장이 실제 할 일과 담당자·마감일을 수정해 확정하세요.
      </small>
    </aside>
  );
}

function ResultDownload({ team, activity }) {
  const { notify } = useUI();
  const [downloading, setDownloading] = useState(false);
  if (!activity?.attachment) return null;
  async function download() {
    setDownloading(true);
    try { await downloadAttachment(team.id, activity.id, activity.attachment.name); }
    catch (error) { notify(error.message); }
    finally { setDownloading(false); }
  }
  return <button type="button" className="button small outline" onClick={download} disabled={downloading}>
    {downloading ? "내려받는 중…" : activity.attachment.name}
  </button>;
}

function ProjectFinish({ team, me, leader, readonly, mutate, busy, changeTab }) {
  const { notify } = useUI();
  const project = team.finish;
  const files = team.activities.filter((item) => item.attachment);
  const result = project?.attachment ? { id: project.attachmentId, attachment: project.attachment } :
    files.find((item) => item.id === project?.activityId);

  async function saveFinish(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const file = fields.get("file");
    if (file?.size > 5 * 1024 * 1024) {
      notify("첨부파일은 5MB까지 올릴 수 있어요.");
      return;
    }
    if (file?.size) {
      await mutate("finish", fields, "마무리 내용을 저장했어요.");
    } else {
      fields.delete("file");
      await mutate("finish", { ...Object.fromEntries(fields), removeAttachment: fields.has("removeAttachment") }, "마무리 내용을 저장했어요.");
    }
  }
  return (
    <div className="team-narrow">
      {leader && !team.finalizedAt && <section className="notice project-finalize">
        <div>
          <h2>프로젝트 마무리 확정</h2>
          <p>확정하면 팀 기록이 잠기고 상호 평가가 열려요. 결과물과 팀 회고는 선택 사항이에요.</p>
        </div>
        <button type="button" className="button lime" disabled={busy}
          onClick={async () => {
            if (!window.confirm("마무리를 확정하면 할 일, 활동 기록, 회고를 수정할 수 없고 상호 평가가 시작돼요. 확정할까요?")) return;
            if (await mutate("finalize", {}, "프로젝트를 확정하고 상호 평가를 열었어요.")) changeTab("reviews");
          }}>마무리 확정하기</button>
      </section>}
      {leader && team.finalizedAt && <section className="notice project-finalize">
        <div>
          <h2>프로젝트 마무리 확정됨</h2>
          <p>확정을 취소하면 팀 기록을 다시 수정할 수 있어요. 제출된 평가는 보관돼요.</p>
        </div>
        <button type="button" className="button outline" disabled={busy}
          onClick={() => {
            const detail = team.evaluationReleased ? "공개된 평가 결과는 잠시 숨겨지고, 다시 확정한 뒤 교수님이 새 공개 일정을 정할 수 있어요." :
              "상호 평가 제출은 다시 확정할 때까지 멈춰요.";
            if (window.confirm(`마무리 확정을 취소하고 팀 기록을 다시 수정할까요? ${detail}`))
              mutate("reopen", {}, "마무리 확정을 취소했어요.");
          }}>마무리 확정 취소</button>
      </section>}
      <section className="card stack-form">
        <h1>프로젝트 마무리</h1>
        {project ? <>
          {(result || project.link) && <>
            <h2>최종 결과물</h2>
            <ResultDownload team={team} activity={result} />
            {project.link && <a className="underlined" href={project.link} target="_blank" rel="noreferrer">결과물 링크 열기</a>}
          </>}
          {project.reflection && <>
            <h2>팀 회고 <small>팀장 작성</small></h2>
            <p className="activity-content">{project.reflection}</p>
          </>}
        </> : <p className="muted">아직 최종 결과물과 회고가 등록되지 않았어요.</p>}
        {leader && !team.finalizedAt && <details className="disclosure">
          <summary>{project ? "마무리 내용 수정" : "최종 결과물과 회고 등록"}</summary>
          <form className="stack-form" key={project?.updatedAt} onSubmit={saveFinish}>
            <Field label="최종 결과물 파일 업로드" hint="새 파일을 올리거나 아래의 기존 파일 또는 링크를 사용하세요. 최대 5MB까지 올릴 수 있어요.">
              <input name="file" type="file" accept=".pdf,.docx,.pptx,.xlsx,.png,.jpg,.jpeg,.txt,.csv" />
            </Field>
            {files.length > 0 && <Field label="활동 기록에 첨부된 파일">
              <select name="activityId" defaultValue={project?.activityId || ""}>
                <option value="">기존 활동 파일 선택 안 함</option>
                {files.map((item) => <option key={item.id} value={item.id}>{item.attachment.name} · {item.title}</option>)}
              </select>
            </Field>}
            {project?.attachment && <label className="checkbox-line">
              <input type="checkbox" name="removeAttachment" />현재 등록된 파일 빼기
            </label>}
            <Field label="결과물 링크"><input name="link" type="url" maxLength={2000} defaultValue={project?.link} /></Field>
            <Field label="팀 회고 (팀장 작성)" hint="잘된 점과 다음에 바꿀 점을 남겨 주세요.">
              <textarea name="reflection" maxLength={4000} defaultValue={project?.reflection} />
            </Field>
            <button className="button lime" disabled={busy}>마무리 내용 저장</button>
          </form>
        </details>}
      </section>
      {IS_HOSTED && <section className="card stack-form">
        <h2>개인 회고</h2>
        {team.members.map((member) => <article key={member.id}>
          <h3>{member.name}</h3>
          <p className="activity-content">{team.reflections?.[member.id]?.text || "아직 회고가 없어요."}</p>
        </article>)}
        {!readonly && !team.finalizedAt && me && <form className="stack-form" onSubmit={async (event) => {
          event.preventDefault();
          await mutate("reflection", Object.fromEntries(new FormData(event.currentTarget)), "내 회고를 저장했어요.");
        }}>
          <Field label="내 개인 회고"><textarea name="reflection" required maxLength={4000}
            defaultValue={team.reflections?.[me.id]?.text} /></Field>
          <button className="button outline" disabled={busy}>내 회고 저장</button>
        </form>}
      </section>}
    </div>
  );
}

const shortTeamDate = (value) => value.slice(5).split("-").map(Number).join("/");
const activityDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
});

function ActivityHeatmap({ team, selectedDate, selectDate }) {
  const today = localDate();
  const firstDate = activityDay.format(new Date(team.createdAt));
  const [page, setPage] = useState(0);
  const end = Date.parse(today + "T12:00:00Z") - page * 14 * 86400000;
  const dates = Array.from({ length: 14 }, (_, index) => new Date(end - (13 - index) * 86400000)
    .toISOString().slice(0, 10)).filter((date) => date >= firstDate);
  const counts = new Map();
  function count(memberId, time) {
    const key = memberId + ":" + activityDay.format(new Date(time));
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  team.activities.forEach((activity) => count(activity.authorId, activity.createdAt));
  team.tasks.forEach((task) => {
    const completedAt = completedTaskTime(task);
    if (task.assigneeId && completedAt) count(task.assigneeId, completedAt);
  });
  return <section className="today-dashboard activity-heatmap" aria-labelledby="activity-heat-heading">
    <div className="today-section-head"><h2 id="activity-heat-heading">팀원 활동</h2>
      <div className="action-row compact">
        <button type="button" className="button small outline" disabled={dates[0] <= firstDate} onClick={() => setPage(page + 1)}>이전 2주</button>
        <span>{shortTeamDate(dates[0])}–{shortTeamDate(dates.at(-1))}</span>
        <button type="button" className="button small outline" disabled={!page} onClick={() => setPage(page - 1)}>다음 2주</button>
      </div>
    </div>
    <div className="today-scroll"><table className="today-heat" style={{ minWidth: 162 + dates.length * 39 }}>
      <thead><tr><th scope="col">팀원</th>{dates.map((date) => <th scope="col" key={date}>
        <button type="button" className="activity-day" aria-pressed={selectedDate === date}
          aria-label={`${shortTeamDate(date)} 활동 기록`} onClick={() => selectDate(date)}>{shortTeamDate(date)}</button>
      </th>)}<th scope="col">기록</th></tr></thead>
      <tbody>{team.members.map((member) => {
        const entries = dates.map((date) => counts.get(member.id + ":" + date) ?? 0);
        return <tr key={member.id}>
          <th scope="row"><span className="today-person"><span className="today-avatar" aria-hidden="true">{member.name[0]}</span>
            <span>{member.name}<small>{member.role}</small></span></span></th>
          {entries.map((count, index) => {
            const date = dates[index];
            const label = `${member.name} · ${shortTeamDate(date)} · 기록 ${count}개`;
            return <td key={date}><button type="button" className={`today-cell level-${Math.min(count, 3)}${date === today ? " current" : ""}`}
              title={label} aria-label={label} aria-pressed={selectedDate === date} onClick={() => selectDate(date)} /></td>;
          })}
          <td>{entries.reduce((sum, count) => sum + count, 0)}개</td>
        </tr>;
      })}</tbody>
    </table></div>
    <div className="today-legend">기록 적음 {[0, 1, 2, 3].map((level) => <i key={level} className={`today-cell level-${level}`} />)} 많음</div>
  </section>;
}

function TodayDashboard({ team, me, leader, readonly, mutate, busy }) {
  const [filter, setFilter] = useState(readonly ? "all" : "mine");
  const [expanded, setExpanded] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const canEditDeadline = !team.finalizedAt && (leader || team.viewer.kind === "professor");
  const [preferences, setPreferences] = useState(me?.preferences ?? []);
  const today = localDate();
  const nextMeeting = nextMeetingDate(team, today);
  const end = Date.parse(today + "T12:00:00Z");
  const tasks = [...team.tasks].sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || a.date.localeCompare(b.date));
  const visible = tasks.filter((task) => filter === "all" || (filter === "mine" ? task.assigneeId === me?.id : task.status === "done"));
  const due = [
    { id: "project", title: "최종 제출일", date: team.deadline },
    ...meetingDates(team).map((date) => ({ id: `meeting-${date}`, title: "팀 회의", date })),
    ...tasks.filter((task) => task.status !== "done"),
  ].filter((item) => item.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
  const deadline = daysUntil(team.deadline);
  const reviews = leader ? tasks.filter((task) => task.review?.status === "pending") : [];
  const avatar = (name) => <span className="today-avatar" aria-hidden="true">{name?.[0] || "·"}</span>;
  const taskDate = (task) => <time dateTime={task.date} className={`today-chip${task.status !== "done" && daysUntil(task.date) <= 2 ? " urgent" : ""}`}>
    {shortTeamDate(task.date)}{task.status !== "done" && task.date < today ? " · 지남" : ""}
  </time>;
  return (
    <div className="today-dashboard">
      <header className="today-project">
        <div className="today-project-name"><h1>{team.name}</h1><p>{team.topic}</p></div>
        <div><span>최종 제출일</span> <time dateTime={team.deadline}>{team.deadline}</time>{" "}
          <strong className={`today-chip${deadline <= 5 ? " urgent" : ""}`}>{deadline === 0 ? "오늘" : deadline > 0 ? `D-${deadline}` : `D+${-deadline}`}</strong>
          {(!readonly || canEditDeadline) && <div className="today-actions">
            <button type="button" aria-expanded={scheduleOpen} aria-controls="today-schedule"
              onClick={() => setScheduleOpen(!scheduleOpen)}>
              {leader ? "일정 수정" : canEditDeadline ? "최종 제출일 수정" : "회의 날짜 수정"}
            </button>
          </div>}
        </div>
        {nextMeeting && <div><span>다음 회의</span> <time dateTime={nextMeeting}>{nextMeeting}</time></div>}
      </header>
      {(!readonly || canEditDeadline) && scheduleOpen && <section id="today-schedule" className="today-task-section">
        <ScheduleForm {...{ team, busy, mutate, canEditDeadline }} canEditMeeting={!readonly} onSaved={() => setScheduleOpen(false)} />
      </section>}
      <div className="today-grid">
        <aside className="today-aside">
          {leader && team.members.length === 1 && <section><h2>팀원 초대</h2>
            <CopyButton text={`${location.origin}${location.pathname}#/lab/join?code=${encodeURIComponent(team.memberCode)}`}>초대 링크 복사</CopyButton>
          </section>}
          <section><h2>다음 마감</h2>{due.length ? <ul>{due.map((task) => <li key={task.id}>{task.title}{taskDate(task)}</li>)}</ul>
            : <p>예정된 마감이 없어요.</p>}</section>
        </aside>
        <div>
          <section aria-labelledby="today-task-heading">
            <div className="today-section-head"><h2 id="today-task-heading">{filter === "mine" ? "내 할 일" : "할 일"} <small>{visible.length}</small></h2>
              <div className="today-actions">
                {["all", ...(!readonly ? ["mine"] : []), "done"].map((key) => (
                  <button type="button" key={key} aria-pressed={filter === key} onClick={() => { setFilter(key); setExpanded(""); }}>
                    {{all:"전체",mine:"내 할 일",done:"완료"}[key]}
                  </button>
                ))}
                {!readonly && <button type="button" className="today-primary" aria-expanded={addOpen} onClick={() => setAddOpen(!addOpen)}>할 일 추가</button>}
              </div>
            </div>
            {addOpen && !readonly && <TaskForm {...{ team, me, leader, busy, mutate }} onDone={() => setAddOpen(false)} />}
            {visible.length ? <div className="today-scroll"><table className="today-task-table">
              <thead><tr><th scope="col">할 일</th><th scope="col">담당자</th><th scope="col">마감</th></tr></thead>
              <tbody>{visible.map((task) => {
                const member = [...team.members, ...(team.formerMembers ?? [])].find((item) => item.id === task.assigneeId);
                const canEdit = !readonly && (leader || task.assigneeId === me?.id);
                const status = task.status === "done" ? "완료" : task.review?.status === "pending" ? "검토 대기"
                  : task.review?.status === "changes" ? "수정 요청" : task.status === "doing" ? "진행 중" : "시작 전";
                return <React.Fragment key={task.id}>
                  <tr><td><button type="button" className="today-task-toggle" aria-expanded={expanded === task.id}
                    onClick={() => setExpanded(expanded === task.id ? "" : task.id)}>
                    <span className={`today-status ${task.status}`} role="img" aria-label={status} title={status}>{task.status === "done" ? "✓" : ""}</span>
                    <span>{task.title}</span>
                    {task.status !== "done" && task.assigneeId === me?.id && Date.parse(task.assignedAt) > end - 7 * 86400000 &&
                      <small className="today-new">최근 배정</small>}
                  </button></td><td><span className="today-person">{avatar(member?.name)}<span>{member?.name || "미배정"}</span></span></td>
                    <td>{taskDate(task)}</td></tr>
                  {expanded === task.id && <tr><td colSpan={3}><TaskRow {...{ task, team, busy, mutate, leader }} readonly={!canEdit} /></td></tr>}
                </React.Fragment>;
              })}</tbody>
            </table></div> : <div className="today-empty">
              {!tasks.length && <img src={logoUrl} alt="" />}
              <strong>{tasks.length ? "이 조건에 해당하는 할 일이 없어요" : "아직 할 일이 없어요"}</strong>
            </div>}
          </section>
          {leader && <section className="today-task-section"><h2>팀장 검토 대기 <small>{reviews.length}</small></h2>
            {!reviews.length && <p className="muted">검토할 결과물이 없어요.</p>}
            {reviews.map((task) => <ReviewRequest key={task.id} {...{ task, team, busy, mutate }} />)}
          </section>}
          <details className="disclosure today-task-section"><summary>팀 달력</summary><TeamCalendar {...{ team, me, leader, readonly, mutate, busy }} /></details>
          {!readonly && <details className="disclosure today-task-section">
            <summary>역할과 일정 설정</summary>
            <div className="stack-form">
              <h2>하고 싶은 역할</h2>
              <div className="preferences">
                {["자료조사", "아이디어", "PPT", "발표", "상관없음"].map((value) => (
                  <label key={value} className={`preference ${preferences.includes(value) ? "chosen" : ""}`}>
                    <input type="checkbox" checked={preferences.includes(value)}
                      disabled={!preferences.includes(value) && preferences.length >= 2}
                      onChange={() => setPreferences(preferences.includes(value) ? preferences.filter((item) => item !== value) : [...preferences, value])} />
                    {value}
                  </label>
                ))}
              </div>
              <div className="today-actions">
                <button type="button" disabled={busy || !preferences.length} onClick={() => mutate("preferences", { preferences }, "선호를 저장했어요.")}>선호 저장</button>
                {leader && !team.assigned && <button type="button" disabled={busy} onClick={async () => {
                  if (await mutate("assign", {}, "담당자를 배정했어요.")) setFilter("all");
                }}>역할 추천</button>}
              </div>
            </div>
            {leader && team.tasks.map((task) => <TaskEdit key={task.id} {...{ task, team, busy, mutate }} />)}
          </details>}
        </div>
      </div>
    </div>
  );
}

function ReviewRequest({ task, team, busy, mutate }) {
  const activity = team.activities.find((item) => item.id === task.review.activityId);
  return <details className="disclosure">
    <summary>검토 요청 · {task.title}</summary>
    <p className="activity-content">{activity?.content}</p>
    <ResultDownload team={team} activity={activity} />
    <form className="stack-form" onSubmit={(event) => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.currentTarget, event.nativeEvent.submitter));
      mutate("taskreview", { id: task.id, ...values }, values.status === "approved" ? "✨ 검토 완료!" : "수정을 요청했어요.");
    }}>
      <Field label="검토 의견" hint="수정을 요청할 때는 의견을 입력해 주세요.">
        <textarea name="note" maxLength={2000} />
      </Field>
      <div className="action-row">
        <button className="button small lime" disabled={busy} name="status" value="approved">검토 완료</button>
        <button className="button small outline" disabled={busy} name="status" value="changes">수정 요청</button>
      </div>
    </form>
  </details>;
}

function Today({ team, me, leader, readonly, mutate, busy, changeTab }) {
  const [selected, setSelected] = useState(me?.preferences || []);
  const [addOpen, setAddOpen] = useState(false);
  const allDone = team.tasks.filter((t) => t.status === "done").length;
  const progress = team.tasks.length
    ? Math.round((allDone / team.tasks.length) * 100)
    : 0;
  const myTasks = (readonly
    ? team.tasks
    : team.tasks.filter((t) => t.assigneeId === me?.id))
    .slice().sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || a.date.localeCompare(b.date));
  const nextTask = myTasks.find((task) => task.status !== "done");
  function select(value) {
    setSelected((current) =>
      current.includes(value)
        ? current.filter((v) => v !== value)
        : current.length < 2
          ? [...current, value]
          : current,
    );
  }
  return (
    <div className="team-narrow">
      {!IS_HOSTED && <p className="helper">
        {team.assigned
          ? "오늘 우리 팀"
          : team.example && !IS_HOSTED
            ? "예시 과제 플랜"
            : "새로운 팀플"}
      </p>}
      <h1 className="team-title">
        {team.name}
        {team.assigned && (
          <span className="pill soft">
            {daysUntil(team.deadline) >= 0
              ? `D-${daysUntil(team.deadline)}`
              : `D+${Math.abs(daysUntil(team.deadline))}`}
          </span>
        )}
      </h1>

      {!team.assigned && !readonly ? (
        <>
          {IS_HOSTED && (
            <section className="card todos-card">
              <h2>내가 할 일 <small>{myTasks.filter((task) => task.status !== "done").length}</small></h2>
              {myTasks.length ? <TaskList tasks={myTasks} {...{ team, readonly, busy, mutate }} /> : (
                <p className="muted">아직 내게 배정된 할 일이 없어요. 직접 할 일을 추가하거나 팀장에게 배정을 요청할 수 있어요.</p>
              )}
              <button className="text-button add-task-button" onClick={() => setAddOpen(!addOpen)} aria-expanded={addOpen}>
                <Plus size={18} /> 할 일 추가
              </button>
              {addOpen && <TaskForm {...{ team, me, leader, busy, mutate }} onDone={() => setAddOpen(false)} />}
            </section>
          )}
          <section className="card onboarding-invite">
            <h2>{leader ? "팀원을 초대해 주세요" : "먼저 하고 싶은 일을 골라 주세요"}</h2>
            <p className="muted">
              {leader ? "초대 링크를 팀 채팅에 공유해 주세요."
                : "선호를 저장하면 팀장이 참고해서 역할을 배정할 수 있어요."}
            </p>
            {leader ? (
              <>
                <div className="action-row compact">
                  <CopyButton
                    text={inviteUrl(team.memberCode)}
                    className="lime"
                  >
                    팀원 초대 링크 복사
                  </CopyButton>
                  <button
                    className="button small outline"
                    onClick={() => changeTab("invite")}
                  >
                    교수님 초대
                  </button>
                </div>
                <small className="helper">팀원 코드: {team.memberCode}</small>
              </>
            ) : (
              <p className="helper">새 팀원 초대는 팀장에게 요청해 주세요.</p>
            )}
          </section>
          {leader && !IS_HOSTED && (
            <section className="card stack-form">
              <h2>팀이 할 일 추가</h2>
              <p className="muted">팀원이 모두 모이기 전에도 할 일을 정할 수 있어요.</p>
              <button className="button small outline" onClick={() => setAddOpen(!addOpen)} aria-expanded={addOpen}>
                <Plus size={18} /> 할 일 추가
              </button>
              {addOpen && <TaskForm team={team} me={me} leader={leader} busy={busy}
                mutate={mutate} onDone={() => setAddOpen(false)} />}
            </section>
          )}
          {!readonly && (
            <section className="card preference-card">
              <h2>
                이번 팀플에서 어떤 일을
                <br />
                가장 하고 싶나요?
              </h2>
              <p className="muted">1~2개만 골라 주세요.</p>
              <div className="preferences">
                {["자료조사", "아이디어", "PPT", "발표", "상관없음"].map(
                  (value) => (
                    <label
                      className={`preference ${selected.includes(value) ? "chosen" : ""}`}
                      key={value}
                    >
                      <input
                        type="checkbox"
                        checked={selected.includes(value)}
                        disabled={
                          !selected.includes(value) && selected.length >= 2
                        }
                        onChange={() => select(value)}
                      />
                      {value}
                    </label>
                  ),
                )}
              </div>
              <button
                className="button lime"
                disabled={!selected.length || busy}
                onClick={() =>
                  mutate(
                    "preferences",
                    { preferences: selected },
                    "선호하는 일을 저장했어요.",
                  )
                }
              >
                이걸로 할게요
              </button>
            </section>
          )}
          <section className="card waiting-card">
            <h2>
              우리 팀을 기다리고 있어요{" "}
              <small>
                {team.members.length}/{team.size}명
              </small>
            </h2>
            {team.members.map((m) => (
              <p className="muted member-waiting" key={m.id}>
                {m.name} ·{" "}
                {m.preferences.length
                  ? m.preferences.join(" · ")
                  : "선호 선택 중"}
              </p>
            ))}
            <p className="helper">
              상단 ‘초대’에서 팀원용 링크와 교수님용 링크를 따로 복사할 수
              있어요.
              <br />
              {team.members.length < team.size
                ? "아직 모두 참여하지 않았어요. 현재 인원으로 먼저 시작할 수도 있어요."
                : "모두 모였어요. 역할을 추천하고 함께 시작해 보세요."}
            </p>
            {leader && (
              <button
                className="button lime"
                disabled={busy || !me?.preferences.length}
                onClick={() =>
                  mutate(
                    "assign",
                    {},
                    "선호를 참고해 할 일을 배정했어요. 팀에 맞게 수정해 주세요.",
                  )
                }
              >
                현재 {team.members.length}명으로 역할 추천
              </button>
            )}
          </section>
          <details className="disclosure">
            <summary>추천 플랜 다시 보기</summary>
            <p className="muted">{team.topic}</p>
            <TaskOverview team={team} />
          </details>
        </>
      ) : (
        <>
          <section className="card todos-card">
            <h2>
              {readonly ? "우리 팀이 할 일" : "내가 할 일"}{" "}
              <small>{myTasks.filter((t) => t.status !== "done").length}</small>
            </h2>
            {!readonly && nextTask && (
              <p className="notice">가장 가까운 마감 <strong>{nextTask.title}</strong> · {nextTask.date}
                {daysUntil(nextTask.date) < 0 && " · 마감 지남"}</p>
            )}
            {myTasks.length ? (
              <TaskList tasks={myTasks} {...{ team, readonly, busy, mutate }} />
            ) : (
              <p className="muted no-tasks">
                {readonly ? "아직 팀에서 등록한 할 일이 없어요." : "아직 배정된 할 일이 없어요. 할 일을 추가하거나 팀장에게 배정을 요청해 보세요."}
              </p>
            )}
            {!readonly && (
              <>
                <button
                  className="text-button add-task-button"
                  onClick={() => setAddOpen(!addOpen)}
                  aria-expanded={addOpen}
                >
                  <Plus size={18} /> 할 일 추가
                </button>
                {addOpen && (
                  <TaskForm
                    team={team}
                    me={me}
                    leader={leader}
                    busy={busy}
                    mutate={mutate}
                    onDone={() => setAddOpen(false)}
                  />
                )}
              </>
            )}
          </section>
          <Guide />
          <section className="progress-section">
            <h2>
              우리 팀은 지금 <span className="olive">{progress}%</span>
            </h2>
            {team.members.map((m) => {
              const tasks = team.tasks.filter((t) => t.assigneeId === m.id);
              const done = tasks.filter((t) => t.status === "done").length;
              return (
                <div className="member-progress" key={m.id}>
                  <span>
                    {m.name}{" "}
                    {m.id === me?.id && <small className="me-badge">나</small>}
                  </span>
                  <progress
                    max={Math.max(tasks.length, 1)}
                    value={done}
                    aria-label={`${m.name}의 할 일 완료율`}
                  />
                  <div>
                    <span>
                      {!tasks.length || !done
                        ? "시작 전"
                        : done === tasks.length
                          ? "모두 완료"
                          : "진행 중"}
                    </span>
                    <small>
                      {done}/{tasks.length}
                    </small>
                  </div>
                </div>
              );
            })}
            <p className="helper">
              등록된 할 일의 완료 비율이에요. 활동의 질이나 최종 기여도를
              평가하는 점수는 아닙니다.
            </p>
          </section>
          <aside className="meeting-notice">
            <CalendarDays size={25} />
            <strong>
              {team.meeting
                ? `다음 회의 · ${team.meeting}`
                : "다음 회의 일정을 기다리고 있어요"}
            </strong>
          </aside>
          <details className="disclosure calendar-disclosure">
            <summary>캘린더 · 팀 일정</summary>
            <TeamCalendar team={team} />
          </details>
          {leader && (
            <details className="disclosure">
              <summary>팀 마감 · 회의 날짜 설정</summary>
              <ScheduleForm team={team} busy={busy} mutate={mutate} />
            </details>
          )}
          <details className="disclosure">
            <summary>
              전체 할 일 · 담당자와 마감일{leader ? " 수정" : ""}
            </summary>
            <TaskOverview team={team} />
            {leader && (
              <div className="task-edit-list">
                {team.tasks.map((task) => (
                  <TaskEdit
                    key={task.id}
                    task={task}
                    team={team}
                    mutate={mutate}
                    busy={busy}
                  />
                ))}
              </div>
            )}
          </details>
        </>
      )}
    </div>
  );
}
function TaskList({ tasks, ...props }) {
  return <div className="task-list">
    {tasks.map((task) => <TaskRow key={task.id} task={task} {...props} />)}
  </div>;
}

function TaskRow({ task, team, readonly, busy, mutate, leader }) {
  const remaining = daysUntil(task.date);
  const done = task.status === "done";
  const review = task.review;
  const awaitingReview = ["pending", "changes"].includes(review?.status);
  const attachment = team.activities.find((item) => item.id === review?.activityId);
  return (
    <article className={`task-row ${done ? "completed" : ""} ${!done && remaining < 0 ? "task-overdue" : ""}`}>
      <div>
        <span
          className={`task-date ${remaining < 0 && !done ? "overdue" : ""}`}
        >
          {done
            ? "완료"
            : remaining > 0
              ? `${remaining}일 남음`
              : remaining === 0
                ? "오늘 마감"
                : `${Math.abs(remaining)}일 지남`}
        </span>
        <h3>{task.title}</h3>
        {task.description && <p className="activity-content">{task.description}</p>}
        {task.requiresDeliverable && <p>결과물 제출과 팀장 검토가 필요해요.</p>}
        {IS_HOSTED && !readonly && <details className="disclosure">
          <summary>할 일 수정·삭제</summary>
          <TaskEdit {...{ task, team, mutate, busy }} canAssign={leader} />
          <button type="button" className="text-button" disabled={busy || review?.status === "pending"}
            onClick={() => {
              if (window.confirm("할 일을 삭제할까요? 연결된 활동 기록은 보관돼요."))
                mutate("task", { id: task.id, remove: true }, "할 일을 삭제했어요.");
            }}>할 일 삭제</button>
        </details>}
        {IS_HOSTED && review && <p>
          {review.status === "pending" ? "검토 대기 중" : review.status === "changes" ? "수정 요청됨" : "검토 완료"}
          {review.note && <> · {review.note}</>}
        </p>}
        {IS_HOSTED && <ResultDownload team={team} activity={attachment} />}
        {IS_HOSTED && !readonly && !done && review?.status !== "pending" && (
          <details className="disclosure">
            <summary>{review?.status === "changes" ? "수정한 결과물 다시 제출" : "결과물 첨부 · 검토 요청"}</summary>
            <form className="stack-form" onSubmit={async (event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const fields = new FormData(form);
              fields.set("taskId", task.id);
              fields.set("title", task.title);
              if (await mutate("activity", fields, "결과물을 올리고 팀장에게 검토를 요청했어요.")) form.reset();
            }}>
              <Field label="결과물 파일" hint="최대 5MB">
                <input name="file" type="file" required accept=".pdf,.docx,.pptx,.xlsx,.png,.jpg,.jpeg,.txt,.csv" />
              </Field>
              <Field label="검토받고 싶은 내용">
                <textarea name="content" required maxLength={10000} rows={2} />
              </Field>
              <button className="button small lime" disabled={busy}>검토 요청</button>
            </form>
          </details>
        )}
      </div>
      <div className="task-actions">
        {!readonly && (
          <>
            {(done || !task.requiresDeliverable) && <button
              className={`button ${done ? "outline" : "lime"}`}
              disabled={busy || awaitingReview}
              onClick={() =>
                mutate(
                  "task",
                  { id: task.id, status: done ? "todo" : "done" },
                  done
                    ? "할 일을 다시 열었어요."
                    : "✨ 할 일을 완료했어요. 수고하셨어요!",
                )
              }
            >
              <Check size={18} />
              {done ? "완료 취소" : "완료하기"}
            </button>}
            {!done && (
              <button
                disabled={busy || task.status === "doing"}
                className="text-button"
                onClick={() =>
                  mutate(
                    "task",
                    { id: task.id, status: "doing" },
                    "진행 중으로 바꿨어요.",
                  )
                }
              >
                {task.status === "doing" ? "진행 중" : "시작하기"}
              </button>
            )}
          </>
        )}
        {readonly && (
          <span className="pill soft">
            {done ? "완료" : task.status === "doing" ? "진행 중" : "시작 전"}
          </span>
        )}
      </div>
    </article>
  );
}
function TaskDescriptionFields({ task }) {
  return <>
    <Field label="할 일 설명"><textarea name="description" maxLength={2000} rows={2} defaultValue={task?.description} /></Field>
    <label><input type="checkbox" name="requiresDeliverable" defaultChecked={task?.requiresDeliverable} /> 결과물 제출과 검토 필요</label>
  </>;
}

function taskFields(form) {
  const fields = new FormData(form);
  const values = Object.fromEntries(fields);
  return IS_HOSTED ? { ...values, requiresDeliverable: fields.has("requiresDeliverable") } : values;
}

function TaskForm({ team, me, leader, mutate, busy, onDone, initialDate = team.deadline }) {
  async function submit(e) {
    e.preventDefault();
    const result = await mutate(
      "task",
      taskFields(e.currentTarget),
      "할 일을 추가했어요.",
    );
    if (result) onDone();
  }
  return (
    <form className="stack-form add-task-form" onSubmit={submit}>
      <Field label="할 일">
        <input
          name="title"
          required
          maxLength={150}
          placeholder="예: 발표 자료 초안 만들기"
        />
      </Field>
      {IS_HOSTED && <TaskDescriptionFields />}
      <div className="form-grid">
        <Field label="마감일">
          <input
            name="date"
            type="date"
            defaultValue={initialDate}
            required
          />
        </Field>
        {leader && (
          <Field label="담당자">
            <select name="assigneeId" defaultValue={me.id}>
              {team.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      <button className="button lime" disabled={busy}>
        할 일 저장 <Plus size={18} />
      </button>
    </form>
  );
}
function assigneeName(team, id) {
  return team.members.find((member) => member.id === id)?.name ??
    team.formerMembers?.find((member) => member.id === id)?.name;
}

function TaskOverview({ team }) {
  return (
    <div className="task-overview">
      {team.tasks.length ? (
        team.tasks.map((t) => (
          <div key={t.id}>
            <span>
              {t.status === "done" ? "✓" : "·"} {t.title}
            </span>
            <small>
              {assigneeName(team, t.assigneeId) ||
                "배정 전"}{" "}
              · {t.date}
            </small>
          </div>
        ))
      ) : (
        <p className="muted">역할 추천 후 할 일을 직접 추가해 주세요.</p>
      )}
    </div>
  );
}
function TaskEdit({ task, team, mutate, busy, canAssign = true }) {
  async function submit(e) {
    e.preventDefault();
    await mutate(
      "task",
      { id: task.id, ...taskFields(e.currentTarget) },
      "할 일을 수정했어요.",
    );
  }
  return (
    <form onSubmit={submit} className="task-edit-form">
      <Field label="할 일 이름">
        <input
          name="title"
          defaultValue={task.title}
          required
          maxLength={150}
        />
      </Field>
      {IS_HOSTED && <TaskDescriptionFields task={task} />}
      {canAssign && <Field label="담당자">
        <select
          name="assigneeId"
          defaultValue={task.assigneeId || team.members[0].id}
        >
          {team.formerMembers?.some((member) => member.id === task.assigneeId) && (
            <option value={task.assigneeId}>{assigneeName(team, task.assigneeId)} (이전 팀원)</option>
          )}
          {team.members.map((m) => (
            <option value={m.id} key={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </Field>}
      <Field label="마감일">
        <input name="date" type="date" defaultValue={task.date} required />
      </Field>
      <button className="button small outline" disabled={busy}>
        저장
      </button>
    </form>
  );
}

function ScheduleForm({ team, busy, mutate, onSaved, canEditDeadline = true, canEditMeeting = true }) {
  const nextMeeting = IS_HOSTED ? nextMeetingDate(team, localDate()) : (team.meeting || "");
  async function submit(e) {
    e.preventDefault();
    const result = await mutate(
      canEditMeeting ? "schedule" : "deadline",
      Object.fromEntries(new FormData(e.currentTarget)),
      "일정을 저장했어요.",
    );
    if (result) onSaved?.();
  }
  return (
    <form onSubmit={submit} className="stack-form schedule-form">
      {canEditDeadline && <Field label="최종 제출일">
        <input
          name="deadline"
          type="date"
          required
          defaultValue={team.deadline}
        />
      </Field>}
      {canEditMeeting && <Field label="다음 회의">
        <input name="meeting" type="date" defaultValue={nextMeeting} key={nextMeeting} />
      </Field>}
      {IS_HOSTED && canEditMeeting && <input type="hidden" name="previousMeeting" value={nextMeeting} />}
      <button className="button lime" disabled={busy}>
        일정 저장
      </button>
    </form>
  );
}
function TeamCalendar({ team, me, leader, readonly, mutate, busy }) {
  const today = localDate();
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [year, mon] = month.split("-").map(Number);
  const days = new Date(year, mon, 0).getDate();
  const first = new Date(year, mon - 1, 1).getDay();
  function move(amount) {
    const next = new Date(year, mon - 1 + amount, 1);
    setMonth(
      `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`,
    );
  }
  const entries = team.tasks.filter((t) => t.date === selected);
  const meetings = meetingDates(team);
  const meeting = meetings.includes(selected);
  const deadline = team.deadline === selected;
  return (
    <div className="team-calendar">
      <div className="calendar-nav">
        <button
          className="icon-button"
          onClick={() => move(-1)}
          aria-label="이전 달"
        >
          <ChevronLeft size={20} />
        </button>
        <h3>
          {year}년 {mon}월
        </h3>
        <button
          className="icon-button"
          onClick={() => move(1)}
          aria-label="다음 달"
        >
          <ChevronRight size={20} />
        </button>
      </div>
      <div className="calendar-grid">
        {"일월화수목금토".split("").map((day) => (
          <div className="day-label" key={day}>
            {day}
          </div>
        ))}
        {Array.from({ length: first }, (_, i) => (
          <div key={`empty-${i}`} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const d = `${month}-${String(i + 1).padStart(2, "0")}`;
          const hasEvent =
            team.tasks.some((t) => t.date === d) ||
            meetings.includes(d) ||
            team.deadline === d;
          return (
            <button
              key={d}
              className={`calendar-day ${d === selected ? "selected" : ""} ${d === today ? "is-today" : ""}`}
              onClick={() => setSelected(d)}
              aria-label={`${d}${hasEvent ? " 일정 있음" : ""}`}
              aria-pressed={d === selected}
            >
              {i + 1}
              {hasEvent && <span className="event-dot" />}
            </button>
          );
        })}
      </div>
      <div className="calendar-events">
        <h3>{selected}</h3>
        {IS_HOSTED && !readonly && me && <button type="button" className="button small outline"
          aria-expanded={adding} onClick={() => setAdding(!adding)}>선택한 날짜에 할 일 추가</button>}
        {IS_HOSTED && !readonly && me && <button type="button" className="button small outline" disabled={busy}
          onClick={() => mutate("meeting", { date: selected, remove: meeting },
            meeting ? "회의 일정을 삭제했어요." : "선택한 날짜에 회의를 추가했어요.")}>
          {meeting ? "선택한 날짜의 회의 삭제" : "선택한 날짜에 회의 추가"}
        </button>}
        {IS_HOSTED && !readonly && me && adding && <TaskForm key={selected} initialDate={selected}
          {...{ team, me, leader, mutate, busy }} onDone={() => setAdding(false)} />}
        {!entries.length && !meeting && !deadline ? (
          <p className="muted">등록된 일정이 없어요.</p>
        ) : (
          <ul>
            {meeting && <li>팀 회의</li>}
            {deadline && <li>프로젝트 마감</li>}
            {entries.map((t) => (
              <li key={t.id}>
                {t.title}{" "}
                <small>
                  {assigneeName(team, t.assigneeId)}
                </small>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Activity({ team, me, readonly, mutate, busy }) {
  const { notify } = useUI();
  const [downloading, setDownloading] = useState("");
  const [selectedDate, setSelectedDate] = useState("");
  const activities = selectedDate ? team.activities.filter((entry) =>
    activityDay.format(new Date(entry.createdAt)) === selectedDate) : team.activities;
  const completed = selectedDate ? team.tasks.filter((task) => {
    const time = completedTaskTime(task);
    return time && activityDay.format(new Date(time)) === selectedDate;
  }) : [];
  async function submit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = new FormData(form);
    const file = fields.get("file");
    if (file?.size > 5 * 1024 * 1024) {
      notify("첨부파일은 5MB까지 올릴 수 있어요.");
      return;
    }
    if (!file?.size) fields.delete("file");
    const result = await mutate(
      "activity",
      file?.size ? fields : Object.fromEntries(fields),
      "함께한 과정을 기록했어요.",
    );
    if (result) form.reset();
  }
  return (
    <>
    {IS_HOSTED && <ActivityHeatmap team={team} selectedDate={selectedDate} selectDate={setSelectedDate} />}
    <div
      className={`two-columns activity-layout ${readonly ? "read-only-columns" : ""}`}
    >
      <section className="card activity-feed">
        <div className="activity-feed-heading">
          <h2>{selectedDate ? `${shortTeamDate(selectedDate)} 활동 기록` : "함께한 과정"}</h2>
          {selectedDate && <button type="button" className="underlined" onClick={() => setSelectedDate("")}>전체 기록 보기</button>}
        </div>
        {completed.length > 0 && <ul>{completed.map((task) => <li key={task.id}>
          {task.review?.status === "approved" ? "검토 승인" : "할 일 완료"} · {task.title}
        </li>)}</ul>}
        {selectedDate && !activities.length ? <p role="status">이 날짜에 남긴 기록이 없어요.</p> : !activities.length ? (
          <Empty icon={NotebookPen} title="첫 기록을 기다리고 있어요">
            완성본이 아니어도 괜찮아요.
            <br />
            지금까지 한 만큼 남겨보세요.
          </Empty>
        ) : (
          <div className="activity-items">
            {activities.map((a) => (
              <article className="activity-item" key={a.id}>
                <div className="activity-author">
                  <span className="avatar small-avatar">{a.authorName[0]}</span>
                  <strong>{a.authorName}</strong>
                  <time dateTime={a.createdAt}>
                    {new Intl.DateTimeFormat("ko-KR", {
                      timeZone: "Asia/Seoul",
                      month: "long",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    }).format(new Date(a.createdAt))}
                  </time>
                </div>
                <h3>{a.title}</h3>
                {a.updatedAt && <small>수정됨</small>}
                {a.taskId && <p className="helper">관련 할 일 · {team.tasks.find((task) => task.id === a.taskId)?.title || a.taskTitle || "삭제된 할 일"}</p>}
                <p className="activity-content">{a.content}</p>
                {a.attachment && IS_HOSTED && (
                  <button className="button small outline" disabled={Boolean(downloading)} onClick={async () => {
                    setDownloading(a.id);
                    try { await downloadAttachment(team.id, a.id, a.attachment.name); }
                    catch (error) { notify(error.message); }
                    finally { setDownloading(""); }
                  }}>
                    {downloading === a.id ? "내려받는 중…" : `첨부파일 받기 · ${a.attachment.name}`}
                  </button>
                )}
                {a.link && (
                  <a
                    className="evidence-link"
                    href={a.link}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    근거 자료 보기 <ExternalLink size={16} />
                  </a>
                )}
                {IS_HOSTED && !readonly && me?.id === a.authorId && team.finish?.activityId !== a.id &&
                  !team.tasks.some((task) => task.review?.activityId === a.id) && <details className="disclosure">
                    <summary>기록 수정·삭제</summary>
                    <form className="stack-form" onSubmit={async (event) => {
                      event.preventDefault();
                      const details = event.currentTarget.closest("details");
                      if (await mutate("activityupdate", { id: a.id, ...Object.fromEntries(new FormData(event.currentTarget)) }, "기록을 수정했어요.")) details.open = false;
                    }}>
                      <Field label="제목"><input name="title" defaultValue={a.title} required maxLength={150} /></Field>
                      <Field label="내용"><textarea name="content" defaultValue={a.content} required maxLength={10000} /></Field>
                      <button className="button small outline" disabled={busy}>수정 저장</button>
                    </form>
                    <button type="button" className="text-button" disabled={busy} onClick={() => {
                      if (window.confirm("이 활동 기록을 삭제할까요?")) mutate("activityremove", { id: a.id }, "기록을 삭제했어요.");
                    }}>기록 삭제</button>
                  </details>}
              </article>
            ))}
          </div>
        )}
      </section>
      {!readonly && (
        <form className="card stack-form activity-form" onSubmit={submit}>
          <h2>오늘의 과정 남기기</h2>
          {IS_HOSTED && team.tasks.length > 0 && <Field label="관련 할 일 (선택)">
            <select name="linkedTaskId" defaultValue="">
              <option value="">선택 안 함</option>
              {team.tasks.map((task) => <option value={task.id} key={task.id}>{task.title}</option>)}
            </select>
          </Field>}
          <Field label="활동 제목">
            <input
              name="title"
              required
              maxLength={150}
              placeholder="예: 경쟁 서비스 5곳 비교"
            />
          </Field>
          <Field label="어떤 일을 했나요?">
            <textarea
              name="content"
              required
              maxLength={10000}
              placeholder="진행한 내용, 발견한 점, 다음 할 일을 적어 주세요."
            />
          </Field>
          {IS_HOSTED ? (
            <Field label="근거 자료 첨부" hint="선택 · 파일 1개 · 최대 5MB">
              <input name="file" type="file" accept=".pdf,.docx,.pptx,.xlsx,.png,.jpg,.jpeg,.txt,.csv" />
            </Field>
          ) : <Field label="근거 자료 링크" hint="선택">
            <input
              name="link"
              type="url"
              maxLength={2000}
              placeholder="https://..."
            />
          </Field>}
          {!IS_HOSTED && <p className="helper">
            공유 문서의 열람 권한도 팀원에게 열어 주세요.
          </p>}
          <button className="button lime" disabled={busy}>
            활동 기록하기 <Plus size={19} />
          </button>
        </form>
      )}
    </div>
    </>
  );
}
function Members({ team, me, leader, readonly, mutate, busy }) {
  const [removing, setRemoving] = useState(null);
  const recordsLocked = IS_HOSTED && Boolean(team.finalizedAt);
  async function submit(e) {
    e.preventDefault();
    await mutate(
      "profile",
      Object.fromEntries(new FormData(e.currentTarget)),
      "내 정보를 저장했어요.",
    );
  }
  return (
    <>
      <section className="card members-card">
        <h2>각자의 역할, 함께하는 목표</h2>
        <div className="members-grid">
          {team.members.map((member) => (
            <article className="card member-card" key={member.id}>
              <span className="avatar">{member.name[0]}</span>
              <h3>
                {member.name} <small>{member.leader ? "팀장" : "팀원"}</small>
              </h3>
              {IS_HOSTED && member.department && <p>{member.department}</p>}
              <p>{member.role === "선호 선택 중" && IS_HOSTED ? "선호 역할 미선택" : member.role}</p>
              <p>{IS_HOSTED ? `팀 제출일 ${team.deadline}` : `기한 ${member.deadline}`}</p>
              <p className="olive member-count">
                활동 기록{" "}
                {team.activities.filter((a) => a.authorId === member.id).length}
                개
              </p>
              {IS_HOSTED && leader && !recordsLocked && !member.leader && (
                removing === member.id ? (
                  <div className="stack-form">
                    <p className="helper">팀방 접근을 해제하고 기존 팀원 초대 링크를 만료시켜요. 활동 기록은 남아요.</p>
                    <div className="action-row compact">
                      <button className="button small dark" disabled={busy} onClick={async () => {
                        const result = await mutate("removemember", { memberId: member.id }, "팀원을 내보냈어요.");
                        if (result) setRemoving(null);
                      }}>내보내기 확인</button>
                      <button className="button small outline" disabled={busy} onClick={() => setRemoving(null)}>취소</button>
                    </div>
                  </div>
                ) : <button className="button small outline" disabled={busy} onClick={() => setRemoving(member.id)}>
                  팀원 내보내기
                </button>
              )}
            </article>
          ))}
        </div>
      </section>
      {!readonly && me && (
        <form className="card stack-form profile-form" onSubmit={submit}>
          <h2>내 정보 수정</h2>
          <div className={recordsLocked ? "profile-department-field" : IS_HOSTED ? "form-grid" : "form-grid three"}>
            {!recordsLocked && <Field label="이름">
              <input
                name="name"
                defaultValue={me.name}
                required
                maxLength={40}
              />
            </Field>}
            {IS_HOSTED && <Field label="학과 (선택)" hint="같은 팀방의 팀원과 승인된 교수님이 볼 수 있어요.">
              <input name="department" defaultValue={me.department} maxLength={60} placeholder="예: 경영학과" />
            </Field>}
            {!IS_HOSTED && <Field label="역할">
              <input
                name="role"
                defaultValue={me.role}
                required
                maxLength={100}
              />
            </Field>}
            {!IS_HOSTED && <Field label="기한">
              <input
                name="deadline"
                type="date"
                defaultValue={me.deadline}
                required
              />
            </Field>}
          </div>
          <button className="button lime" disabled={busy}>
            변경 저장 <Check size={18} />
          </button>
        </form>
      )}
    </>
  );
}
const evaluationDateFormat = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short",
});

function evaluationInputDate(iso) {
  return iso ? new Date(Date.parse(iso) + 9 * 3600000).toISOString().slice(0, 16) : "";
}

function addCalendarDays(day, count) {
  return day ? new Date(Date.parse(day) + count * 86400000).toISOString().slice(0, 10) : "";
}

function EvaluationScheduleForm({ schedule, mutate, busy }) {
  const today = localDate();
  const [storedDate, storedTime] = evaluationInputDate(schedule?.deadlineAt).split("T");
  const [storedReleaseDay, storedReleaseTime] = evaluationInputDate(schedule?.releaseAt).split("T");
  const [day, setDay] = useState(storedDate || addCalendarDays(today, 7));
  const [time, setTime] = useState(storedTime || "23:59");
  const [releaseRule, setReleaseRule] = useState(() => {
    if (!schedule || schedule.releaseAt === schedule.deadlineAt) return "deadline";
    return storedReleaseDay === addCalendarDays(storedDate, 1) && storedReleaseTime === "09:00" ? "morning" : "custom";
  });
  const [releaseDay, setReleaseDay] = useState(storedReleaseDay || "");
  const [releaseTime, setReleaseTime] = useState(storedReleaseTime || "09:00");
  const deadlineAt = day && time ? `${day}T${time}` : "";
  const releaseAt = releaseRule === "deadline" ? deadlineAt :
    releaseRule === "morning" ? (day ? `${addCalendarDays(day, 1)}T09:00` : "") :
      ((releaseDay || day) && releaseTime ? `${releaseDay || day}T${releaseTime}` : "");
  const format = (value) => evaluationDateFormat.format(new Date(value + ":00+09:00"));
  return <form className="stack-form" onSubmit={(event) => {
    event.preventDefault();
    mutate("evaluationschedule", { deadlineAt, releaseAt }, "평가 일정을 저장했어요.");
  }}>
    <Field label="평가 마감일" hint="달력에서 날짜를 선택해 주세요. 한국 시간 기준이에요.">
      <input type="date" required min={storedDate && storedDate < today ? storedDate : today} value={day}
        onChange={(event) => setDay(event.target.value)} />
    </Field>
    <details className="disclosure">
      <summary>마감 시간 변경 · {time || "시간 선택"}</summary>
      <Field label="마감 시간"><input type="time" required value={time}
        onChange={(event) => setTime(event.target.value)} /></Field>
    </details>
    <Field label="학생에게 익명 결과 공개">
      <select value={releaseRule} onChange={(event) => setReleaseRule(event.target.value)}>
        <option value="deadline">마감과 동시에</option>
        <option value="morning">마감 다음 날 오전 9시</option>
        <option value="custom">공개 일시 직접 선택</option>
      </select>
    </Field>
    {releaseRule === "custom" && <div className="form-grid">
      <Field label="공개 날짜"><input type="date" required min={day} value={releaseDay || day}
        onChange={(event) => setReleaseDay(event.target.value)} /></Field>
      <Field label="공개 시간"><input type="time" required value={releaseTime}
        onChange={(event) => setReleaseTime(event.target.value)} /></Field>
    </div>}
    {deadlineAt && releaseAt && <div className="notice">
      <p>평가 마감 · {format(deadlineAt)}</p>
      <p>결과 공개 · {format(releaseAt)}</p>
    </div>}
    {releaseAt && deadlineAt && releaseAt < deadlineAt && <ErrorText>결과 공개는 마감과 같거나 그 이후여야 해요.</ErrorText>}
    <button className="button outline" disabled={busy || !deadlineAt || !releaseAt || releaseAt < deadlineAt}>평가 일정 저장</button>
  </form>;
}

function EvaluationSchedule({ team, readonly, mutate, busy }) {
  const schedule = team.evaluationSchedule;
  return <section className="card stack-form">
    <h2>평가 일정</h2>
    {!team.finalizedAt ? <p>프로젝트 마무리가 확정되면 상호 평가가 시작돼요.</p> : <>
      {schedule ? <dl>
        <dt>평가 마감</dt><dd>{evaluationDateFormat.format(new Date(schedule.deadlineAt))}</dd>
        <dt>결과 공개</dt><dd>{evaluationDateFormat.format(new Date(schedule.releaseAt))}</dd>
      </dl> : <p>교수님이 평가 마감과 결과 공개 일시를 정할 수 있어요.</p>}
      {readonly && !team.evaluationReleased && <EvaluationScheduleForm key={schedule?.deadlineAt + "|" + schedule?.releaseAt}
        {...{ schedule, mutate, busy }} />}
    </>}
  </section>;
}

function EvaluationProgress({ team }) {
  const memberIds = new Set(team.members.map(({ id }) => id));
  const required = Math.max(0, memberIds.size - 1);
  const submissions = new Map();
  for (const { authorId, targetId, createdAt } of team.evaluations) {
    if (createdAt < (team.evaluationStartedAt || team.finalizedAt) || authorId === targetId ||
        !memberIds.has(authorId) || !memberIds.has(targetId)) continue;
    if (!submissions.has(authorId)) submissions.set(authorId, new Set());
    submissions.get(authorId).add(targetId);
  }
  const completed = team.members.filter(({ id }) => submissions.get(id)?.size === required).length;
  return <section className="card evaluation-progress" aria-labelledby="evaluation-progress-title">
    <h2 id="evaluation-progress-title">팀원별 평가 제출 현황</h2>
    {!team.finalizedAt ? <p>프로젝트 마무리가 확정되면 제출 현황을 볼 수 있어요.</p> :
      required === 0 ? <p>평가할 동료가 없어요.</p> : <>
        <p><strong>{completed} / {team.members.length}명</strong> 제출 완료</p>
        <ul>
          {team.members.map(({ id, name }) => {
            const count = submissions.get(id)?.size ?? 0;
            return <li key={id}>
              <strong>{name}</strong>
              <span>동료 평가 {count === required ? "제출 완료" : count > 0 ? "일부 제출" : "미제출"} · {count}/{required}명</span>
            </li>;
          })}
        </ul>
      </>}
  </section>;
}

const originalEvaluationCriteria = [
  ["participation", "참여도"],
  ["responsibility", "책임감"],
  ["communication", "소통"],
];

// The five CATME dimensions (Loughry et al., 2007; Ohland et al., 2012).
const teamworkEvaluationCriteria = [
  ["contribution", "과업 기여"],
  ["cooperation", "협력과 의사소통"],
  ["coordination", "일정·진행 관리"],
  ["quality", "결과물 품질 관리"],
  ["skills", "지식·기술 활용"],
];

const evaluationCriteria = IS_HOSTED ? teamworkEvaluationCriteria : originalEvaluationCriteria;

const evaluationGuides = {
  participation: ["팀 작업에 거의 참여하지 않음", "요청을 받은 뒤 일부 작업에 참여함", "맡은 작업에 꾸준히 참여함", "맡은 일 외에도 필요한 작업을 도움", "필요한 일을 먼저 찾아 팀을 도움"],
  responsibility: ["약속한 일을 마치지 못함", "반복해서 확인한 뒤에야 일을 마침", "맡은 일을 마감에 맞춰 끝냄", "작업을 제때 끝내고 다음 담당자에게 전달함", "일정 문제를 미리 공유하고 해결함"],
  communication: ["진행 상황을 거의 공유하지 않음", "확인을 요청받으면 진행 상황을 답함", "진행 상황과 필요한 내용을 공유함", "변경 사항과 어려움을 먼저 공유함", "의견을 정리하고 팀의 합의를 도움"],
  contribution: [
    "맡은 과업의 결과물을 거의 제출하지 않음",
    "맡은 과업의 일부를 제출함",
    "맡은 과업을 약속한 범위까지 완료함",
    "맡은 과업을 마치고 비어 있는 작업을 도와줌",
    "중요한 작업 공백을 찾아 해결하고 결과를 공유함",
  ],
  cooperation: [
    "필요한 정보를 공유하지 않거나 의견을 묵살함",
    "요청을 받으면 참여하거나 필요한 정보를 공유함",
    "필요한 정보를 공유하고 팀원의 의견을 들음",
    "의견을 고르게 듣고 이견을 정리함",
    "이견을 조율해 팀이 함께 결정하도록 도움",
  ],
  coordination: [
    "지연이나 변경을 팀에 알리지 않음",
    "확인을 요청받은 뒤 일정 문제를 알림",
    "진행 상황을 공유하고 약속한 일정을 지킴",
    "지연 가능성을 미리 알리고 대안을 제시함",
    "팀 전체의 일정을 조율해 지연을 예방함",
  ],
  quality: [
    "요구사항이나 오류를 확인하지 않고 제출함",
    "지적받은 항목 위주로 결과물을 수정함",
    "요구사항에 맞게 결과물을 점검하고 수정함",
    "근거를 대조해 누락이나 오류를 미리 보완함",
    "공통 검토 기준을 마련해 팀 결과물의 완성도를 높임",
  ],
  skills: [
    "필요한 방법이나 도구를 과업에 거의 활용하지 않음",
    "도움을 받아 필요한 방법이나 도구를 일부 활용함",
    "과업에 맞는 지식과 도구를 활용해 작업을 완료함",
    "새로 배운 방법을 적용해 작업의 문제를 해결함",
    "방법을 개선하고 팀원도 활용할 수 있게 공유함",
  ],
};

function evaluationScores(data) {
  return evaluationCriteria.map(([name]) => Number(data.get(name)));
}

function EvaluationScoreFields({ scores }) {
  return evaluationCriteria.map(([name, label], index) => (
    <Field label={label} key={name}>
      <select name={name} required defaultValue={scores?.[index] ?? ""}>
        <option value="" disabled>점수 선택</option>
        {[1, 2, 3, 4, 5].map((score) => (
          <option key={score} value={score}>
            {score}점 · {evaluationGuides[name][score - 1]}
          </option>
        ))}
      </select>
    </Field>
  ));
}

function EvaluationScoreSummary({ scores }) {
  const criteria = scores.length === teamworkEvaluationCriteria.length ? teamworkEvaluationCriteria : originalEvaluationCriteria;
  return <p className="score-summary">{criteria.map(([, label], index) => (
    <span key={label}>{label} <strong>{scores[index]}</strong></span>
  ))}</p>;
}

function SelfAssessments({ team, readonly, mutate, busy }) {
  const own = team.selfAssessment;
  const previousCriteria = own && own.scores.length !== evaluationCriteria.length;
  if (readonly) return <section className="card stack-form">
    <h2>팀원별 자기평가</h2>
    {team.members.map(({ id, name }) => {
      const assessment = team.selfAssessments?.[id];
      return assessment ? <details className="disclosure" key={id}>
        <summary>{name} · 제출 완료</summary>
        <EvaluationScoreSummary scores={assessment.scores} />
        <p className="activity-content">{assessment.comment}</p>
      </details> : <p key={id}>{name} · 미제출</p>;
    })}
  </section>;
  return <section className="card stack-form">
    <h2>내 기여 돌아보기</h2>
    {team.evaluationOpen ? <>
      <p>{own ? "자기평가를 제출했어요. 이제 동료 평가를 작성할 수 있어요." :
        "동료 평가를 시작하기 전에 내가 맡은 일과 팀에 기여한 점을 돌아봐 주세요."}</p>
      {previousCriteria && <>
        <p className="helper">기존 항목으로 제출한 점수예요. 수정할 때는 아래 다섯 항목을 선택해 주세요.</p>
        <EvaluationScoreSummary scores={own.scores} />
      </>}
      <form className="stack-form" onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        mutate("selfassessment", { scores: evaluationScores(data), comment: data.get("comment") },
          own ? "자기평가를 수정했어요." : "자기평가를 제출했어요.");
      }}>
        <EvaluationScoreFields scores={previousCriteria ? undefined : own?.scores} />
        <Field label="내가 기여한 점과 다음에 개선할 점">
          <textarea name="comment" maxLength={2000} required defaultValue={own?.comment} />
        </Field>
        <p className="helper">자기평가는 나와 열람 권한을 받은 교수님이 볼 수 있어요.</p>
        <button className="button lime" disabled={busy}>{own ? "자기평가 수정" : "자기평가 제출"}</button>
      </form>
    </> : own ? <>
      <EvaluationScoreSummary scores={own.scores} />
      <p className="activity-content">{own.comment}</p>
    </> : <p>제출한 자기평가가 없어요.</p>}
  </section>;
}

function Reviews({ team, me, readonly, mutate, busy }) {
  const targets = team.members.filter((m) => m.id !== me?.id);
  const [targetId, setTargetId] = useState(targets[0]?.id || "");
  const [studentFilter, setStudentFilter] = useState("");
  const students = new Map(team.members.map(({ id, name }) => [id, name]));
  if (readonly) for (const evaluation of team.evaluations) {
    if (!students.has(evaluation.targetId)) students.set(evaluation.targetId, evaluation.targetName);
  }
  const displayedEvaluations = readonly && studentFilter ?
    team.evaluations.filter((evaluation) => evaluation.targetId === studentFilter) : team.evaluations;
  async function submit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const result = await mutate(
      "evaluation",
      {
        targetId,
        scores: evaluationScores(data),
        comment: data.get("comment"),
        privateComment: data.get("privateComment") || "",
      },
      "상호 평가를 저장했어요.",
    );
    if (result) form.reset();
  }
  return (
    <>
    {IS_HOSTED && readonly && <EvaluationProgress team={team} />}
    <div className="two-columns review-layout">
      <section className="card review-results">
        <h2>{readonly ? "상호 평가 결과" : "내가 작성한 평가"}</h2>
        <p className="helper review-description">
          {readonly
            ? "팀 전체의 평가를 학점 산정에 참고할 수 있어요."
            : "교수님은 작성자를 확인할 수 있어요. 공개일이 되면 평가를 받은 팀원도 이름 없이 점수와 의견을 볼 수 있어요."}
        </p>
        {readonly && <Field label="평가받은 학생">
          <select value={studentFilter} onChange={(event) => setStudentFilter(event.target.value)}>
            <option value="">학생 전체</option>
            {[...students].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </Field>}
        {!displayedEvaluations.length ? (
          <Empty icon={Users} title={studentFilter ? "이 학생에게 제출된 평가가 없어요." : "아직 작성된 평가가 없어요."} />
        ) : (
          <div className="evaluation-list">
            {displayedEvaluations.map((e) => (
              <article className="evaluation" key={e.id}>
                <h3>
                  {e.targetName}{" "}
                  <small>
                    평균 {(e.scores.reduce((a, b) => a + b, 0) / e.scores.length).toFixed(1)}{" "}
                    / 5
                  </small>
                </h3>
                <p className="helper">
                  {readonly && `작성자 · ${e.authorName} · `}
                  {e.createdAt.slice(0, 10)}
                </p>
                <EvaluationScoreSummary scores={e.scores} />
                {e.comment && <p className="activity-content">{e.comment}</p>}
                {readonly && e.privateComment && <div className="notice"><strong>교수님에게만 전달된 의견</strong>
                  <p className="activity-content">{e.privateComment}</p></div>}
              </article>
            ))}
          </div>
        )}
        {team.receivedEvaluations && <>
          <h2>내가 받은 평가</h2>
          {!team.receivedEvaluations.length && <p>공개된 평가가 없어요.</p>}
          {team.receivedEvaluations.map(({ scores, comment }, index) => <article className="evaluation" key={index}>
            <EvaluationScoreSummary scores={scores} />
            {comment && <p className="activity-content">{comment}</p>}
          </article>)}
        </>}
      </section>
      <div className="stack-form">
      {IS_HOSTED && <EvaluationSchedule {...{ team, readonly, mutate, busy }} />}
      {IS_HOSTED && team.finalizedAt && <SelfAssessments {...{ team, readonly, mutate, busy }} />}
      {!readonly && (!IS_HOSTED || (team.evaluationOpen && team.selfAssessment)) && (
        <section className="card">
          <h2>동료의 기여 돌아보기</h2>
          {!targets.length ? (
            <p className="helper">
              다른 팀원이 참여하면 상호 평가를 시작할 수 있어요.
            </p>
          ) : (
            <form className="stack-form review-form" onSubmit={submit}>
              <Field label="평가할 팀원">
                <select
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                >
                  {targets.map((m) => (
                    <option value={m.id} key={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </Field>
              <EvaluationScoreFields />
              <Field label="함께한 과정에 대한 의견 (선택)">
                <textarea
                  name="comment"
                  maxLength={2000}
                  placeholder="동료의 기여와 개선할 점을 적어 주세요. 이름이나 개인 정보는 적지 마세요."
                />
              </Field>
              {IS_HOSTED && <Field label="교수님에게만 전달할 의견 (선택)">
                <textarea name="privateComment" maxLength={2000} />
              </Field>}
              <button className="button lime" disabled={busy}>
                평가 저장 <Check size={18} />
              </button>
              <p className="helper">
                같은 팀원을 다시 평가하면 이전 평가가 수정됩니다.
              </p>
            </form>
          )}
          {IS_HOSTED && <Field label="근거 자료 링크 (선택)"><input name="link" type="url" maxLength={2000} placeholder="https://…" /></Field>}
        </section>
      )}
      {!readonly && team.finalizedAt && !team.evaluationOpen && <p>상호 평가 제출이 마감됐어요.</p>}
      </div>
    </div>
    </>
  );
}
function CopyButton({ text, children, className = "outline", icon = false }) {
  const { notify } = useUI();
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      notify("클립보드에 복사했어요.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      notify(
        "브라우저에서 복사가 허용되지 않았어요. 아래 초대 코드를 선택해 복사해 주세요.",
      );
    }
  }
  return (
    <button
      type="button"
      className={`button small ${className}`}
      onClick={copy}
    >
      {icon && (copied ? <Check size={18} /> : <Copy size={18} />)}
      {copied ? "복사 완료" : children}
    </button>
  );
}
function Invites({ team, mutate, busy }) {
  const [recoveryCode, setRecoveryCode] = useState("");
  const expired = IS_HOSTED && Date.parse(team.inviteExpiresAt) <= Date.now();
  return (
    <>
      <div className="invite-grid">
        {[
          [
            "팀원 초대",
            "초대 코드와 이름을 입력해 팀방에 참여해요.",
            team.memberCode,
          ],
          [
            "교수님 초대",
            IS_HOSTED ? "팀장이 승인하면 진행 상황과 상호 평가를 열람할 수 있어요." : "진행 상황과 상호 평가를 열람할 수 있어요.",
            team.professorCode,
          ],
        ].map(([title, copy, code]) => (
          <section className="invitation-box" key={title}>
            <h2>{title}</h2>
            <p className="helper">{copy}</p>
            <p className="invite-code">{expired ? "만료됨" : code}</p>
            {!expired && <div className="action-row compact">
              <CopyButton text={code} icon>
                코드 복사
              </CopyButton>
              <CopyButton text={inviteUrl(code)}>
                초대 링크 복사 <Arrow />
              </CopyButton>
            </div>}
          </section>
        ))}
      </div>
      <p className="helper invitation-help">
        {IS_BROWSER_DEMO
          ? "이 초대 코드와 링크는 같은 브라우저에서 다른 역할을 체험하는 용도입니다. 다른 기기나 브라우저와는 팀방이 공유되지 않습니다."
          : "초대 코드를 가진 사람은 참여할 수 있어요. 교수님용 코드는 공개 게시하지 말고 초대할 분에게만 전달해 주세요."}
      </p>
      {IS_HOSTED && (
        <>
          <section className="card stack-form">
            <h2>팀장 권한 복구 코드</h2>
            <p>팀방에 다시 들어갈 수 없을 때 이 코드로 팀장 권한을 복구할 수 있어요. 새로 발급하면 이전 코드는 사용할 수 없어요.</p>
            {recoveryCode ? <CopyButton text={recoveryCode}>복구 코드 복사</CopyButton> :
              <button type="button" className="button small outline" disabled={busy} onClick={async () => {
                const result = await mutate("recovery", {}, "복구 코드를 발급했어요. 본인만 볼 수 있는 곳에 보관해 주세요.");
                if (result?.recoveryCode) setRecoveryCode(result.recoveryCode);
              }}>복구 코드 발급</button>}
          </section>
          <section className="card stack-form">
            <h2>초대 관리</h2>
            <p className="muted">
              초대는 7일 동안 유효해요. 새로 발급하면 이전 코드가 만료되고, 이미 참여한 사람은 계속 이용할 수 있어요.
            </p>
            {!expired && <p className="helper">만료일 {new Date(team.inviteExpiresAt).toLocaleString("ko-KR")}</p>}
            <button className="button small outline" disabled={busy}
              onClick={() => mutate("invites", {}, "새 초대 코드가 발급되었어요.")}>
              새 초대 발급
            </button>
            <h3>교수님 열람 요청</h3>
            {team.professorRequests?.length > 0 && <p className="muted">교수님이 알려준 확인 번호와 일치하는 요청을 승인해 주세요.</p>}
            {team.professorRequests?.length ? team.professorRequests.map((request) => (
              <div className="action-row compact" key={request.account}>
                <strong>{request.name} · {request.verification}</strong>
                <span>{request.status === "approved" ? "승인됨" : request.status === "revoked" ? "해제됨" : "승인 대기"}</span>
                <button className="button small outline" disabled={busy} onClick={() => mutate("professor", {
                  account: request.account, status: request.status === "approved" ? "revoked" : "approved",
                }, "교수님 열람 권한을 변경했어요.")}>
                  {request.status === "approved" ? "열람 권한 해제" : "열람 승인"}
                </button>
                {request.status === "pending" && <button className="button small outline" disabled={busy}
                  onClick={() => mutate("professor", { account: request.account, status: "revoked" }, "열람 요청을 거절했어요.")}>거절</button>}
              </div>
            )) : <div className="stack-form">
              <p>아직 열람 요청이 없어요. 교수님이 초대 링크에서 요청을 보내면 여기에서 승인하거나 거절할 수 있어요.</p>
              {!expired && <CopyButton text={inviteUrl(team.professorCode)}>교수님 초대 링크 복사</CopyButton>}
            </div>}
          </section>
        </>
      )}
    </>
  );
}

import React, { createContext, useContext, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  HashRouter,
  Routes,
  Route,
  Link,
  Navigate,
  useLocation,
} from "react-router-dom";
import { X, ArrowUpRight } from "lucide-react";
import { request } from "./api";
import { IS_BROWSER_DEMO, IS_HOSTED, USE_HASH_ROUTING, logoUrl } from "./config";
import { Landing } from "./pages/Landing";
import { Lab, Join, NewTeam, Plan } from "./pages/Lab";
import { Team } from "./pages/Team";
import { Account, AccountRecovery, HostedAccount } from "./pages/Account";
import { AnimatedLogo } from "./AnimatedLogo";
import "./styles.css";

const UIContext = createContext(null);
export const useUI = () => useContext(UIContext);
export function Arrow() {
  return <ArrowUpRight size={19} aria-hidden="true" />;
}
export function Logo() {
  return (
    <Link to="/" aria-label="다가치 홈" className="logo">
      <img src={logoUrl} alt="다가치" />
    </Link>
  );
}
function Header() {
  const { pathname } = useLocation();
  const landing = pathname === "/" &&
    !(USE_HASH_ROUTING && new URLSearchParams(window.location.search).get("recovery") === "1");
  const { open, account } = useUI();
  const accountLink = IS_HOSTED
    ? <Link to={account && !account.guest ? "/account" : "/login"} className="account-link">{account && !account.guest ? "내 계정" : "로그인"}</Link>
    : !IS_BROWSER_DEMO && <Link to="/login" className="account-link">{account ? "내 계정" : "로그인"}</Link>;
  return (
    <header
      className={`site-header ${landing ? "landing-header" : "lab-header"}`}
    >
      <div className="header-inner">
        <div className="brand">
          <AnimatedLogo />
          {!landing && (
            <Link to="/lab" className="lab-label">
              {IS_HOSTED ? "팀방" : "실험실"}
            </Link>
          )}
        </div>
        {landing ? (
          <nav aria-label="메인 메뉴">
            {accountLink}
            <button className={IS_HOSTED ? "landing-contact" : "text-button"} onClick={() => open("contact")}>
              문의하기
            </button>
            <a
              href="#about"
              onClick={(event) => {
                event.preventDefault();
                document
                  .getElementById("about")
                  ?.scrollIntoView({ behavior: "smooth" });
              }}
            >
              다가치 소개
            </a>
            {!IS_HOSTED && <Link className="button lime" to="/lab">
              팀 생성하기 <Arrow />
            </Link>}
          </nav>
        ) : (
          <nav className="lab-actions" aria-label={IS_HOSTED ? "팀방 메뉴" : "실험실 메뉴"}>
            {accountLink}
            <button
              className="button dark contact-button"
              onClick={() => open("contact")}
            >
              문의하기 <Arrow />
            </button>
          </nav>
        )}
      </div>
    </header>
  );
}
export function Footer({ landing = false }) {
  const { open } = useUI();
  return landing ? (
    <footer className="landing-footer">
      <Logo />
      <span>다 같이 해서 더 가치 있는 팀플</span>
      <button className="underlined" onClick={() => open("privacy")}>
        개인정보 안내
      </button>
      <small>© 2026 다가치</small>
    </footer>
  ) : (
    <footer className="lab-footer">
      {IS_HOSTED ? "다가치 · 함께한 과정이 공정한 평가의 근거가 되도록" : "다가치 실험실 · 함께한 과정이 공정한 평가의 근거가 되도록"}
    </footer>
  );
}
export function Consent({ checked, onChange, short = false }) {
  const { open } = useUI();
  return (
    <div className="consent">
      <label>
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>
          {IS_BROWSER_DEMO
            ? "이 브라우저에 팀방 기록을 저장하는 데 동의합니다."
            : "팀방 기록의 저장·공유에 동의합니다."}
          {!short &&
            !IS_BROWSER_DEMO &&
            " 활동은 팀방 참여자가 볼 수 있습니다. 교수님은 상호 평가의 작성자를 확인할 수 있고, 평가를 받은 팀원은 공개된 점수와 의견을 익명으로 볼 수 있습니다."}
        </span>
      </label>
      <button
        type="button"
        className="underlined"
        onClick={() => open("privacy")}
      >
        개인정보 안내
      </button>
    </div>
  );
}
export function Field({ label, hint, children }) {
  const id = React.useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint && <small>{hint}</small>}
      {React.cloneElement(children, { id })}
    </div>
  );
}
export function Empty({ icon: Icon, title, children }) {
  return (
    <div className="empty">
      {Icon && <Icon size={35} strokeWidth={1.8} />}
      <p>{title}</p>
      {children && <div className="muted">{children}</div>}
    </div>
  );
}
export function ErrorText({ children }) {
  return children ? (
    <p className="error-text" role="alert">
      {children}
    </p>
  ) : null;
}

function Modal({ kind, close }) {
  const { account, setAccount } = useUI();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  useEffect(() => {
    const previous = document.activeElement;
    const dialog = document.querySelector('[role="dialog"]');
    dialog?.querySelector("button, input")?.focus();
    const handler = (e) => {
      if (e.key === "Escape") close();
      if (e.key === "Tab") {
        const nodes = [
          ...dialog.querySelectorAll("button, input, select, textarea, a[href]"),
        ].filter(
          (el) => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length,
        );
        if (e.shiftKey && document.activeElement === nodes[0]) {
          e.preventDefault();
          nodes.at(-1)?.focus();
        } else if (!e.shiftKey && document.activeElement === nodes.at(-1)) {
          e.preventDefault();
          nodes[0]?.focus();
        }
      }
    };
    document.addEventListener("keydown", handler);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handler);
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, [close]);
  async function submit(e) {
    if (IS_BROWSER_DEMO) return;
    e.preventDefault();
    setBusy(true);
    setError("");
    const values = Object.fromEntries(new FormData(e.currentTarget));
    try {
      if (IS_HOSTED && !account) {
        const result = await request("/api/account/guest", {});
        setAccount(result.account);
      }
      await request("/api/submissions", {
        ...values,
        consent: values.consent === "on",
        kind: "contact",
      });
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  const privacy = kind === "privacy";
  return (
    <div
      className="modal-backdrop"
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        className="modal card"
      >
        <button
          className="icon-button modal-close"
          onClick={close}
          aria-label="닫기"
        >
          <X />
        </button>
        <span className="eyebrow">DAGACHI</span>
        <h2 id="modal-title">
          {privacy ? "개인정보 안내" : "다가치에 문의하기"}
        </h2>
        {privacy ? (
          <div className="privacy-copy">
            <p>
              다가치는 팀 프로젝트의 할 일, 일정, 활동 기록을 관리하는 서비스입니다.
            </p>
            <h3>어떤 내용을 저장하나요?</h3>
            {IS_BROWSER_DEMO ? (
              <p>이 버전의 팀방 기록은 현재 브라우저에 저장됩니다.</p>
            ) : (
              <>
                <p>
                  팀방의 이름, 역할, 할 일, 일정, 활동 기록과 상호 평가는 서버에 저장됩니다.
                  {IS_HOSTED
                    ? " 팀방을 만들거나 참여할 때 학과를 입력하면 해당 팀방에 저장됩니다. 회원가입 시 이름, 아이디와 비밀번호 해시를 저장합니다. 로그인 상태는 브라우저에 저장됩니다. 복구용 이메일을 등록하면 계정 복구에 사용합니다."
                    : "회원가입 시 이름, 이메일과 비밀번호 해시를 저장하고, 로그인 상태는 쿠키로 유지합니다."}
                  참여한 팀방은 계정에 연결되어 다른 기기에서도 열 수 있습니다.
                </p>
                <h3>누가 볼 수 있나요?</h3>
                <p>
                  팀방 기록은 참여한 팀원과 교수님이 볼 수 있습니다. 상호 평가는
                  작성자와 열람 권한을 받은 교수님이 볼 수 있습니다. 교수님이 정한 공개 일시 이후에는 평가를 받은 팀원에게 점수와 의견이 익명으로 표시됩니다.
                  {IS_HOSTED && " 자기평가는 작성자와 열람 권한을 받은 교수님이 볼 수 있습니다."}
                  {IS_HOSTED ? "열람 권한을 받은 교수님은 팀에 피드백을 남길 수 있습니다." : "교수님은 열람만 할 수 있습니다."}
                </p>
              </>
            )}
            <h3>문의 정보는 어떻게 처리하나요?</h3>
            <p>
              {IS_BROWSER_DEMO
                ? "문의에 입력한 이름, 이메일, 내용은 FormSubmit을 통해 운영자 이메일로 전송됩니다."
                : "문의에 입력한 이름, 이메일, 내용은 답변을 위해 서버에 저장됩니다."}
            </p>
            {IS_HOSTED && <><h3>팀방 기록 보관 기준</h3>
              <p>마무리가 확정된 팀방의 할 일, 활동 기록, 첨부파일, 공동 문서, 화상회의 링크, 회고와 평가는 확정일부터 90일이 지나면 자동 삭제돼요. 평가 결과 공개일이 더 늦으면 공개일부터 계산해요.</p>
              <p>자동 삭제는 매일 실행되며, 마무리를 확정하지 않은 팀방은 이 기준의 대상에서 제외돼요. 더 일찍 삭제가 필요하면 아래 방법으로 요청할 수 있어요.</p>
              <h3>계정 탈퇴와 데이터 삭제 요청</h3>
              <p>내 계정의 계정 관리에서 삭제 요청을 보낼 수 있어요. 요청을 받으면 운영자가 본인 여부와 공동 팀 기록의 처리 범위를 확인해요.</p></>}
          </div>
        ) : done ? (
          <div className="success-state">
            <span className="success-mark">✓</span>
            <h3>문의가 접수되었어요.</h3>
            <p>답변이 필요한 경우 문의에 입력한 이메일로 연락드려요.</p>
            <button className="button lime" onClick={close}>
              확인
            </button>
          </div>
        ) : (
          <form
            action={IS_BROWSER_DEMO ? "https://formsubmit.co/jinyoungrang0502@gmail.com" : undefined}
            method="POST"
            onSubmit={submit}
            className="stack-form"
          >
            <p className="muted">궁금한 점이나 개선 의견을 남겨 주세요.</p>
            {!IS_BROWSER_DEMO && <Field label="문의 유형">
              <select name="category" required defaultValue={kind === "deletion" ? "deletion" : ""}>
                <option value="" disabled>문의 유형 선택</option>
                <option value="bug">버그 신고</option>
                <option value="suggestion">개선 제안</option>
                <option value="classroom">수업 도입 문의</option>
                <option value="deletion">회원 탈퇴·데이터 삭제</option>
                <option value="other">기타</option>
              </select>
            </Field>}
            {IS_BROWSER_DEMO && (
              <>
                <input type="hidden" name="_subject" value="[다가치] 새 문의" />
                <input type="text" name="_honey" hidden tabIndex={-1} autoComplete="off" />
              </>
            )}
            <Field label="이름">
              <input
                name="name"
                required
                maxLength={40}
                autoComplete="name"
                placeholder="이름을 입력해 주세요"
              />
            </Field>
            <Field label="이메일">
              <input
                name="email"
                type="email"
                required
                maxLength={200}
                autoComplete="email"
                placeholder="hello@example.com"
              />
            </Field>
            <Field label="문의 내용">
              <textarea name="message" required maxLength={4000} />
            </Field>
            <label className="checkbox-line">
              <input type="checkbox" name="consent" required />
              이름·이메일·문의 내용을 답변에 사용하는 데 동의합니다.
            </label>
            {IS_BROWSER_DEMO && (
              <a className="underlined" href="https://formsubmit.co/privacy.pdf" target="_blank" rel="noreferrer">
                FormSubmit 개인정보 처리방침
              </a>
            )}
            <ErrorText>{error}</ErrorText>
            <button className="button lime" disabled={busy}>
              {busy ? "접수 중…" : "문의 보내기"} <Arrow />
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
function ScrollReset() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}
function RequireAccount({ children }) {
  const { account } = useUI();
  const location = useLocation();
  if (IS_BROWSER_DEMO || account) return children;
  if (account === undefined) return <p role="status">접속 상태 확인 중…</p>;
  if (IS_HOSTED) return <GuestEntry />;
  return <Navigate to="/login" state={{ returnTo: location.pathname + location.search }} replace />;
}
function GuestEntry() {
  const { setAccount } = useUI();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    request("/api/account/guest", {}).then(({ account }) => {
      if (active) setAccount(account);
    }).catch((failure) => {
      if (active) setError(failure.message);
    });
    return () => { active = false; };
  }, [attempt, setAccount]);
  return (
    <main className="narrow page-main">
      {error ? (
        <>
          <ErrorText>{error}</ErrorText>
          <button className="button lime" onClick={() => {
            setError("");
            setAttempt((value) => value + 1);
          }}>다시 접속하기</button>
        </>
      ) : <p role="status">다가치에 접속하는 중이에요…</p>}
    </main>
  );
}
function AccountHome({ manage = false }) {
  const { account, setAccount, open } = useUI();
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState("");
  async function logout() {
    setLoggingOut(true);
    setError("");
    try {
      const result = await request("/api/account/logout", {});
      setAccount(result.account);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setLoggingOut(false);
    }
  }
  return (
    <>
      <main className="narrow page-main">
        <h1 className="account-page-title">{manage && account && !account.guest ? "계정 관리" : "내 계정"}</h1>
        {account === undefined ? <p role="status">접속 상태 확인 중…</p> : account && !account.guest ? (
          <section className="card stack-form account-form">
            <p className="account-display-name"><strong>{account.name}</strong> 님</p>
            {manage ? <div className="action-row">
              <Link className="button outline" to="/account/email">복구용 이메일</Link>
              <button className="button outline" onClick={() => open("deletion")}>회원 탈퇴·데이터 삭제 요청</button>
              <button className="button outline" disabled={loggingOut} onClick={logout}>
                {loggingOut ? "로그아웃 중…" : "로그아웃"}
              </button>
              <Link className="underlined" to="/account">내 계정으로 돌아가기</Link>
            </div> : <div className="action-row">
              <Link className="button lime" to="/lab?view=mine">내 팀방</Link>
              <Link className="button outline" to="/account/manage">계정 관리</Link>
            </div>}
            <ErrorText>{error}</ErrorText>
          </section>
        ) : (
          <section className="card stack-form account-form">
            <p>계정으로 로그인하면 참여한 팀방을 다른 기기에서도 열 수 있어요.</p>
            <div className="action-row">
              <Link className="button lime" to="/login">로그인</Link>
              <Link className="button outline" to="/signup">회원가입</Link>
            </div>
          </section>
        )}
      </main>
    </>
  );
}
class ErrorBoundary extends React.Component {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    return this.state.error ? (
      <main className="fatal-state">
        <h1>화면을 불러오지 못했어요.</h1>
        <p>저장된 팀방 데이터는 그대로 남아 있어요.</p>
        <button className="button lime" onClick={() => location.reload()}>
          다시 불러오기
        </button>
      </main>
    ) : (
      this.props.children
    );
  }
}
const SiteRouter = USE_HASH_ROUTING ? HashRouter : BrowserRouter;
function App() {
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState("");
  const [account, setAccount] = useState(undefined);
  useEffect(() => {
    if (IS_BROWSER_DEMO) return;
    let cancelled = false;
    request("/api/account/session")
      .then((result) => {
        if (cancelled) return;
        if (result.returnTo) location.hash = result.returnTo;
        setAccount(result.account);
      })
      .catch(() => { if (!cancelled) setAccount(null); });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(timeout);
  }, [toast]);
  const close = React.useCallback(() => setModal(null), []);
  return (
    <ErrorBoundary>
      <UIContext.Provider value={{ open: setModal, notify: setToast, account, setAccount }}>
        <SiteRouter>
          {IS_BROWSER_DEMO && (
            <aside className="demo-notice" role="note">
              <strong>브라우저 저장 모드</strong>
              <span>
                기록은 이 브라우저에만 저장됩니다. 다른 기기와 공유되지
                않습니다.
              </span>
            </aside>
          )}
          <ScrollReset />
          <Header />
          <Routes>
            <Route path="/" element={
              USE_HASH_ROUTING && new URLSearchParams(window.location.search).get("recovery") === "1"
                ? <Account /> : <Landing />
            } />
            {!IS_BROWSER_DEMO && (
              <>
                <Route path="/login" element={IS_HOSTED ? <HostedAccount key="login" /> : <Account key="login" />} />
                <Route path="/signup" element={IS_HOSTED ? <HostedAccount key="signup" signup /> : <Account key="signup" signup />} />
              </>
            )}
            {IS_HOSTED && <Route path="/account" element={<AccountHome />} />}
            {IS_HOSTED && <Route path="/account/manage" element={<AccountHome manage />} />}
            {IS_HOSTED && <Route path="/account/recovery" element={<AccountRecovery key="reset" />} />}
            {IS_HOSTED && <Route path="/account/email" element={<AccountRecovery key="link" linkEmail />} />}
            <Route path="/lab" element={<RequireAccount><Lab /></RequireAccount>} />
            <Route path="/lab/plan" element={IS_HOSTED ? <Navigate to="/lab" replace /> : <RequireAccount><Plan /></RequireAccount>} />
            <Route path="/lab/new" element={<RequireAccount><NewTeam /></RequireAccount>} />
            <Route path="/lab/join" element={<RequireAccount><Join /></RequireAccount>} />
            <Route path="/lab/team/:teamId" element={<RequireAccount><Team /></RequireAccount>} />
            <Route
              path="*"
              element={
                <>
                  <main className="narrow page-main">
                    <h1>페이지를 찾을 수 없어요.</h1>
                    <Link className="button lime" to="/">
                      홈으로 돌아가기
                    </Link>
                  </main>
                </>
              }
            />
          </Routes>
          {modal && <Modal kind={modal} close={close} />}
          {toast && (
            <div className="toast" role="status">
              {toast}
            </div>
          )}
        </SiteRouter>
      </UIContext.Provider>
    </ErrorBoundary>
  );
}
createRoot(document.getElementById("root")).render(<App />);

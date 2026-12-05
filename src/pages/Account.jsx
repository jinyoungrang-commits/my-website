import React, { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { request } from "../api";
import { IS_HOSTED } from "../config";
import { ErrorText, Field, Header, useUI } from "../main";

export function HostedAccount({ signup = false }) {
  const { account, setAccount } = useUI();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const { state } = useLocation();
  const { open } = useUI();
  const title = signup ? "회원가입" : "로그인";

  async function submit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (signup && values.password !== values.confirmPassword) {
      setError("두 비밀번호가 일치하지 않아요.");
      return;
    }
    delete values.confirmPassword;
    if (signup) values.consent = values.consent === "on";
    setBusy(true);
    setError("");
    try {
      const result = await request(signup ? "/api/account/signup" : "/api/account/login", values);
      if (signup) setSignupEmail(values.email.trim());
      setAccount(result.account);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  if (account && !account.guest) {
    return signupEmail
      ? <Navigate to="/account/email" state={{ signupEmail }} replace />
      : <Navigate to={state?.returnTo || "/lab?view=mine"} replace />;
  }
  return (
    <>
      <Header />
      <main className="narrow page-main">
        <h1>{title}</h1>
        <form className="card stack-form account-form" onSubmit={submit}>
          {account?.guest && (
            <p className="muted">{signup
              ? "이 브라우저에서 게스트로 참여한 팀방을 새 계정으로 이어서 이용할 수 있어요."
              : "게스트로 참여한 팀방을 이어서 이용하려면 이 브라우저에서 먼저 회원가입해 주세요."}</p>
          )}
          {signup && <Field label="이름">
            <input name="name" required maxLength={40} autoComplete="name" />
          </Field>}
          <Field label={signup ? "아이디" : "아이디 또는 이메일"}
            hint={signup ? "영문자로 시작하는 4~24자. 영문, 숫자, 밑줄, 하이픈을 사용할 수 있어요." : undefined}>
            <input name={signup ? "username" : "identifier"} required autoComplete="username"
              autoCapitalize="none" spellCheck={false} maxLength={signup ? 24 : 254}
              minLength={signup ? 4 : undefined} />
          </Field>
          <Field label="비밀번호" hint={signup ? "8자 이상" : undefined}>
            <input name="password" type={showPassword ? "text" : "password"} required minLength={signup ? 8 : undefined}
              maxLength={signup ? 72 : 128} autoComplete={signup ? "new-password" : "current-password"} />
          </Field>
          <button type="button" className="underlined" aria-pressed={showPassword}
            onClick={() => setShowPassword(!showPassword)}>{showPassword ? "비밀번호 숨기기" : "비밀번호 보기"}</button>
          {signup && <Field label="비밀번호 확인">
            <input name="confirmPassword" type={showPassword ? "text" : "password"} required
              minLength={8} maxLength={72} autoComplete="new-password" />
          </Field>}
          {signup && <Field label="이메일" hint="평소 쓰는 주소를 입력해 주세요. 아이디 찾기와 비밀번호 재설정에 사용해요.">
            <input name="email" type="email" required maxLength={254} autoComplete="email" />
          </Field>}
          {signup && <>
            <details className="disclosure">
              <summary>이용 조건</summary>
              <p>팀플에 필요한 자료만 올리고, 공유할 권한이 있는 자료를 사용해 주세요. 팀원의 동의 없이 다른 사람의 개인정보나 평가 내용을 외부에 공유하지 마세요.</p>
            </details>
            <label className="checkbox-line"><input name="consent" type="checkbox" required /> 이용 조건과 계정 정보의 수집·이용에 동의합니다.</label>
            <button type="button" className="underlined" onClick={() => open("privacy")}>개인정보 안내</button>
          </>}
          <ErrorText>{error}</ErrorText>
          <button className="button lime" disabled={busy || account === undefined}>
            {busy ? "처리 중…" : signup ? "이메일 인증으로 계속" : title}
          </button>
          <Link className="underlined" to={signup ? "/login" : "/signup"} state={state}>
            {signup ? "이미 계정이 있어요 · 로그인" : "회원가입"}
          </Link>
          {!signup && <div className="action-row">
            <Link className="underlined" to="/account/recovery?mode=id">아이디 찾기</Link>
            <Link className="underlined" to="/account/recovery?mode=password">비밀번호 재설정</Link>
          </div>}
        </form>
      </main>
    </>
  );
}

export function AccountRecovery({ linkEmail = false }) {
  const { account } = useUI();
  const { search, state } = useLocation();
  const signupEmail = linkEmail ? state?.signupEmail : undefined;
  const mode = new URLSearchParams(search).get("mode");
  const passwordMode = !linkEmail && mode === "password";
  const idMode = !linkEmail && mode === "id";
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [email, setEmail] = useState(signupEmail || "");
  const [codeSent, setCodeSent] = useState(false);
  const [resendUntil, setResendUntil] = useState(0);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [resent, setResent] = useState(false);
  const [alsoReset, setAlsoReset] = useState(false);
  const [identifier, setIdentifier] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const resetPassword = passwordMode || (!idMode && alsoReset);
  const title = linkEmail ? (signupEmail ? "가입 이메일 인증" : "복구용 이메일")
    : passwordMode ? "비밀번호 재설정" : idMode ? "아이디 찾기" : "아이디 찾기 · 비밀번호 재설정";
  const base = `/api/account/recovery/${linkEmail ? "link" : "reset"}`;
  const member = Boolean(account && !account.guest);

  useEffect(() => {
    if (!linkEmail || !member) return;
    let active = true;
    request("/api/account/recovery/email")
      .then((result) => { if (active) setRegisteredEmail(result.email); })
      .catch((failure) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [linkEmail, member]);

  useEffect(() => {
    if (!resendUntil) return;
    const update = () => {
      const seconds = Math.max(0, Math.ceil((resendUntil - Date.now()) / 1000));
      setResendSeconds(seconds);
      if (!seconds) setResendUntil(0);
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [resendUntil]);

  async function sendCode(resending) {
    await request(base + "-start", { email });
    setCodeSent(true);
    setResent(resending);
    setResendSeconds(120);
    setResendUntil(Date.now() + 120000);
  }

  async function resendCode() {
    if (busy || resendSeconds) return;
    setBusy(true);
    setError("");
    try {
      await sendCode(true);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      if (!codeSent) {
        await sendCode(false);
      } else {
        if (resetPassword && values.password !== values.confirmPassword) {
          setError("새 비밀번호가 서로 달라요.");
          return;
        }
        const result = await request(base + "-confirm", { email, code: values.code,
          ...(resetPassword ? { password: values.password } : {}),
        });
        if (linkEmail) setRegisteredEmail(result.email);
        else setIdentifier(result.identifier);
        setDone(true);
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  if (linkEmail && account !== undefined && !member) return <Navigate to="/account" replace />;
  return (
    <>
      <Header />
      <main className="narrow page-main">
        <h1>{title}</h1>
        <form className="card stack-form account-form" onSubmit={submit}>
          {linkEmail && registeredEmail && <p>등록된 이메일 <strong>{registeredEmail}</strong></p>}
          {done ? (
            <div role="status">
              <p>{linkEmail ? "복구용 이메일을 저장했어요." : <>아이디는 <strong>{identifier}</strong>예요.</>}</p>
              {!linkEmail && resetPassword && <p>비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.</p>}
            </div>
          ) : (
            <>
              {!codeSent ? (
                <Field label={linkEmail && registeredEmail ? "새 복구용 이메일" : "복구용 이메일"}
                  hint={linkEmail ? undefined : "미리 등록하고 인증한 이메일 주소를 입력해 주세요."}>
                  <input type="email" value={email} onChange={(event) => setEmail(event.target.value)}
                    required maxLength={254} autoComplete="email" />
                </Field>
              ) : (
                <>
                  <p role="status">{resent ? "인증 코드를 다시 요청했어요. "
                    : linkEmail ? "인증 코드를 요청했어요. " : ""}
                    {linkEmail ? "받은편지함과 스팸함을 확인해 주세요."
                      : "미리 인증한 주소라면 코드를 받을 수 있어요. 받은편지함과 스팸함을 확인해 주세요."} <strong>{email}</strong></p>
                  <Field label="메일에 있는 인증 코드">
                    <input name="code" required maxLength={35} autoComplete="one-time-code" spellCheck={false} />
                  </Field>
                  {!linkEmail && !passwordMode && !idMode && <label>
                    <input type="checkbox" checked={alsoReset}
                      onChange={(event) => setAlsoReset(event.target.checked)} /> 비밀번호도 재설정하기
                  </label>}
                  {resetPassword && (
                    <>
                      <Field label="새 비밀번호" hint="8자 이상">
                        <input name="password" type="password" minLength={8} maxLength={72} required autoComplete="new-password" />
                      </Field>
                      <Field label="새 비밀번호 확인">
                        <input name="confirmPassword" type="password" minLength={8} maxLength={72} required autoComplete="new-password" />
                      </Field>
                    </>
                  )}
                </>
              )}
              <ErrorText>{error}</ErrorText>
              <button className="button lime" disabled={busy || (linkEmail && !member)}>
                {busy ? "처리 중…" : codeSent ? "인증 코드 확인" : "인증 코드 보내기"}
              </button>
              {codeSent && (
                <div className="action-row">
                  <button type="button" className="button small outline" disabled={busy || resendSeconds > 0} onClick={resendCode}>
                    {resendSeconds ? `코드 다시 보내기 (${resendSeconds}초 후)` : "코드 다시 보내기"}
                  </button>
                  <button type="button" className="underlined" disabled={busy} onClick={() => {
                    setCodeSent(false);
                    setAlsoReset(false);
                    setError("");
                  }}>이메일 주소 변경</button>
                </div>
              )}
            </>
          )}
          {(!signupEmail || done) && (
            <Link className="underlined" to={signupEmail ? "/lab?view=mine" : linkEmail ? "/account/manage" : "/login"}>
              {signupEmail ? "내 팀방으로 이동" : linkEmail ? "계정 관리로 돌아가기" : "로그인으로 돌아가기"}
            </Link>
          )}
        </form>
      </main>
    </>
  );
}

export function Account({ signup = false }) {
  const { account, setAccount } = useUI();
  const { state } = useLocation();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reset, setReset] = useState(false);
  const title = signup ? "회원가입" : "로그인";
  const recovery = IS_HOSTED && new URLSearchParams(window.location.search).get("recovery") === "1";
  const startAsGuest = IS_HOSTED && !account && !signup && !reset && !recovery;

  async function enterAsGuest() {
    setBusy(true);
    setError("");
    try {
      const result = await request("/api/account/guest", {});
      setAccount(result.account);
      navigate(state?.returnTo || "/lab", { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (recovery && account) {
        await request("/api/account/password", values);
        window.location.replace("/");
        return;
      }
      if (reset) {
        await request("/api/account/recovery", values);
        setReset(false);
        setMessage("가입한 이메일이라면 비밀번호 재설정 안내를 보내드려요.");
        return;
      }
      const result = await request(
        `/api/account/${account ? "logout" : signup ? "signup" : "login"}`,
        values,
      );
      setAccount(result.account);
      if (result.confirmEmail) setMessage("이메일로 보낸 확인 링크를 열어 가입을 완료해 주세요.");
      if (result.account && state?.returnTo) navigate(state.returnTo, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Header />
      <main className="narrow page-main">
        <h1>{recovery || reset ? "비밀번호 재설정" : account?.guest ? "게스트 이용 중" : account ? "내 계정" : title}</h1>
        <form className="card stack-form account-form" onSubmit={submit}>
          {startAsGuest && (
            <>
              <button type="button" className="button lime" disabled={busy || account === undefined} onClick={enterAsGuest}>
                회원가입 없이 시작하기
              </button>
              <p className="muted">게스트로 참여한 팀방은 이 브라우저에 접속 상태가 남아 있는 동안 다시 열 수 있어요.</p>
            </>
          )}
          {recovery && account ? (
            <Field label="새 비밀번호">
              <input name="password" type="password" required minLength={8} maxLength={128}
                autoComplete="new-password" />
            </Field>
          ) : account?.guest ? (
            <p className="muted">게스트 이용을 종료하면 이 브라우저에서 참여한 팀방을 다시 열 수 없어요.</p>
          ) : account ? (
            <>
              <p>{account.name}님</p>
              <p className="muted">{account.email}</p>
            </>
          ) : (
            <>
              {signup && (
                <Field label="이름">
                  <input name="name" required maxLength={40} autoComplete="name" />
                </Field>
              )}
              <Field label="이메일">
                <input name="email" type="email" required maxLength={254} autoComplete="username" />
              </Field>
              {!reset && <Field label="비밀번호" hint={signup ? "8~128자" : undefined}>
                <input name="password" type="password" required minLength={8} maxLength={128}
                  autoComplete={signup ? "new-password" : "current-password"} />
              </Field>}
            </>
          )}
          <ErrorText>{error}</ErrorText>
          {message && <p role="status">{message}</p>}
          <button className="button lime" disabled={busy || account === undefined}>
            {busy || account === undefined ? "처리 중…" : recovery && account ? "새 비밀번호 저장"
              : reset ? "재설정 이메일 보내기" : account?.guest ? "게스트 이용 종료"
              : account ? "로그아웃" : title}
          </button>
          {IS_HOSTED && !signup && !account && !recovery && (
            <button type="button" className="underlined" onClick={() => {
              setReset(!reset);
              setMessage("");
              setError("");
            }}>
              {reset ? "로그인으로 돌아가기" : "비밀번호 찾기"}
            </button>
          )}
          {account ? (
            <Link className="underlined" to={IS_HOSTED ? "/lab?view=mine" : "/lab"}>
              {IS_HOSTED ? "내 팀방 열기" : "실험실로 이동"}
            </Link>
          ) : (
            <Link className="underlined" to={signup ? "/login" : "/signup"} state={state}>
              {signup ? "이미 계정이 있어요" : "회원가입"}
            </Link>
          )}
        </form>
      </main>
    </>
  );
}

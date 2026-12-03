import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { request } from "../api";
import { IS_HOSTED } from "../config";
import { ErrorText, Field, Header, useUI } from "../main";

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

import { createClient } from "@supabase/supabase-js";

const url = "https://vjchpaepbxwbzhygddna.supabase.co";
const publishableKey = import.meta.env.VITE_DAGACHI_SUPABASE_KEY;
if (!publishableKey?.startsWith("sb_publishable_"))
  throw new Error("다가치 데이터베이스 공개 키를 설정해 주세요.");
const client = createClient(url, publishableKey);
const pendingInvite = "dagachi.pending-invite";
const redirectUrl = () => new URL("/", location.origin).href;
const recoveryUrl = () => new URL("/?recovery=1", location.origin).href;

function account(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.is_anonymous ? "게스트" : user.user_metadata?.name || user.email,
    guest: user.is_anonymous === true,
  };
}

export async function hostedRequest(path, input, binary = false) {
  if (path === "/api/account/session") {
    const invite = location.hash.slice(1);
    if (invite.startsWith("/lab/join?")) sessionStorage.setItem(pendingInvite, invite);
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    const returnTo = data.session ? sessionStorage.getItem(pendingInvite) : null;
    if (returnTo) sessionStorage.removeItem(pendingInvite);
    return { account: account(data.session?.user), returnTo };
  }
  if (path === "/api/account/signup") {
    const { data, error } = await client.auth.signUp({
      email: input.email, password: input.password,
      options: { data: { name: input.name.trim() }, emailRedirectTo: redirectUrl() },
    });
    if (error) throw error;
    return { account: account(data.session?.user), confirmEmail: !data.session };
  }
  if (path === "/api/account/login") {
    const { data, error } = await client.auth.signInWithPassword(input);
    if (error) throw new Error("이메일, 비밀번호 또는 이메일 인증 상태를 확인해 주세요.");
    sessionStorage.removeItem(pendingInvite);
    return { account: account(data.user) };
  }
  if (path === "/api/account/guest") {
    const current = await client.auth.getSession();
    if (current.error) throw current.error;
    const existing = current.data.session?.user;
    if (existing) return { account: account(existing) };
    const { data, error } = await client.auth.signInAnonymously();
    if (error) throw new Error("게스트로 접속하지 못했어요. 잠시 후 다시 시도해 주세요.");
    sessionStorage.removeItem(pendingInvite);
    return { account: account(data.user) };
  }
  if (path === "/api/account/logout") {
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) throw error;
    return { account: null };
  }
  if (path === "/api/account/recovery") {
    const { error } = await client.auth.resetPasswordForEmail(input.email, { redirectTo: recoveryUrl() });
    if (error) throw error;
    return {};
  }
  if (path === "/api/account/password") {
    const { error } = await client.auth.updateUser({ password: input.password });
    if (error) throw error;
    return {};
  }
  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  const multipart = input instanceof FormData;
  const response = await fetch(`${url}/functions/v1/dagachi-api${path}`, {
    method: input === undefined ? "GET" : "POST",
    headers: {
      apikey: publishableKey,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(input === undefined || multipart ? {} : { "Content-Type": "application/json" }),
    },
    ...(input === undefined ? {} : { body: multipart ? input : JSON.stringify(input) }),
  });
  if (binary && response.ok) return response.blob();
  const result = await response.json();
  if (!response.ok) throw Object.assign(
    new Error(result.error || "요청을 완료하지 못했어요."), { status: response.status },
  );
  return result;
}

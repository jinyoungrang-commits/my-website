import { expect, test } from "@playwright/test";

const animation = ".animated-logo-playing";
const storageKey = "dagachi.logo.last-playback";

async function freezeClock(page) {
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
}

function headerLogo(page) {
  return page.locator("header").getByRole("link", { name: "다가치 홈" });
}

test("로고가 정지 상태에서 시작해 한 번 재생되며, 화면 이동 후에도 같은 영상과 주기를 유지한다", async ({ page }) => {
  await freezeClock(page);
  await page.goto("/");
  const logo = headerLogo(page);
  const video = logo.locator("video");
  await expect(logo.locator("img")).toHaveAttribute("alt", "다가치 홈");
  await expect(video).not.toHaveClass(animation.slice(1));
  await expect(video.locator("source").nth(0)).toHaveAttribute("type", "video/webm");
  await expect(video.locator("source").nth(1)).toHaveAttribute("type", "video/mp4");
  await page.clock.runFor(999);
  await expect(video).not.toHaveClass(animation.slice(1));
  await page.clock.runFor(1);
  await expect(video).toHaveClass(animation.slice(1));
  await expect.poll(() => video.evaluate((node) => node.duration)).toBeCloseTo(8.5, 1);
  await video.evaluate((node) => { window.initialLogoVideo = node; });
  await page.locator("header").getByRole("link", { name: "로그인", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await video.evaluate((node) => node === window.initialLogoVideo)).toBe(true);
  const [imageBounds, videoBounds] = await Promise.all([logo.locator("img").boundingBox(), video.boundingBox()]);
  expect(videoBounds).toEqual(imageBounds);
  await expect(video).not.toHaveClass(animation.slice(1), { timeout: 11000 });
  await page.clock.fastForward(29999);
  await expect(video).not.toHaveClass(animation.slice(1));
  await page.clock.runFor(1);
  await expect(video).toHaveClass(animation.slice(1));
});

test("새로고침은 이전 재생 시각부터 남은 시간을 사용한다", async ({ page }) => {
  await freezeClock(page);
  await page.goto("/");
  await page.evaluate((key) => sessionStorage.setItem(key, String(Date.now() - 10000)), storageKey);
  await page.reload();
  const video = headerLogo(page).locator("video");
  await expect(video).toBeAttached();
  await page.clock.fastForward(19999);
  await expect(video).not.toHaveClass(animation.slice(1));
  await page.clock.runFor(1);
  await expect(video).toHaveClass(animation.slice(1));
  await page.evaluate((key) => sessionStorage.setItem(key, String(Date.now() - 31000)), storageKey);
  await page.reload();
  await expect(video).toBeAttached();
  await page.clock.runFor(10);
  await expect(video).toHaveClass(animation.slice(1));
});

test("백그라운드 탭에서는 타이머를 멈추고 돌아오면 이어간다", async ({ page }) => {
  await page.addInitScript(() => {
    window.logoTestHidden = false;
    Object.defineProperty(document, "hidden", { get: () => window.logoTestHidden });
  });
  await freezeClock(page);
  await page.goto("/");
  const video = headerLogo(page).locator("video");
  await expect(video).toBeAttached();
  const setHidden = (hidden) => page.evaluate((value) => {
    window.logoTestHidden = value;
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
  await page.clock.runFor(400);
  await setHidden(true);
  await page.clock.fastForward(60000);
  await expect(video).not.toHaveClass(animation.slice(1));
  await setHidden(false);
  await page.clock.runFor(599);
  await expect(video).not.toHaveClass(animation.slice(1));
  await page.clock.runFor(1);
  await expect(video).toHaveClass(animation.slice(1));
  await setHidden(true);
  await expect(video).not.toHaveClass(animation.slice(1));
  expect(await video.evaluate((node) => node.paused)).toBe(true);
  await setHidden(false);
  await expect(video).toHaveClass(animation.slice(1));
});

test("동작 줄이기와 재생 실패에서는 정지 로고가 유지된다", async ({ page }) => {
  await page.addInitScript(() => {
    window.logoPlayAttempts = 0;
    HTMLMediaElement.prototype.play = () => {
      window.logoPlayAttempts++;
      return Promise.reject(new DOMException("Blocked", "NotAllowedError"));
    };
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await freezeClock(page);
  await page.goto("/");
  const logo = headerLogo(page);
  await expect(logo.locator("img")).toBeVisible();
  await expect(logo.locator("video")).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(logo.locator("video")).toBeAttached();
  await page.clock.fastForward(31000);
  await expect(logo.locator("video")).not.toHaveClass(animation.slice(1));
  await expect(logo.locator("img")).toBeVisible();
  expect(await page.evaluate(() => window.logoPlayAttempts)).toBe(1);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), storageKey)).toBeNull();
});

test("WebM을 받을 수 없으면 MP4로 재생한다", async ({ page }) => {
  await page.route("**/dagachi-logo.webm", (route) => route.abort());
  await freezeClock(page);
  await page.goto("/");
  const video = headerLogo(page).locator("video");
  await expect(video).toBeAttached();
  await page.clock.runFor(1000);
  await expect(video).toHaveClass(animation.slice(1));
  expect(await video.evaluate((node) => node.currentSrc)).toMatch(/dagachi-logo\.mp4$/);
});

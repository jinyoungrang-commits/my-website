import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

const logoDirectory = `${import.meta.env.BASE_URL}logo/`;
const poster = `${logoDirectory}dagachi-logo-static.png`;
const motionPreference = "(prefers-reduced-motion: reduce)";
const lastPlaybackKey = "dagachi.logo.last-playback";
const initialDelay = 1000;
const playbackInterval = 30000;

function initialPlaybackTime(now) {
  try {
    const previous = sessionStorage.getItem(lastPlaybackKey);
    const time = Number(previous);
    if (previous && Number.isFinite(time) && time > 0 && time <= now)
      return Math.max(now, time + playbackInterval);
  } catch {
    // A blocked storage area should not affect playback within this page.
  }
  return now + initialDelay;
}

export function AnimatedLogo() {
  const videoRef = useRef(null);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia(motionPreference).matches);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const preference = window.matchMedia(motionPreference);
    function update() {
      setReducedMotion(preference.matches);
      if (preference.matches) setPlaying(false);
    }
    preference.addEventListener("change", update);
    update();
    return () => preference.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || reducedMotion) return;
    video.muted = true;
    const now = Date.now();
    let nextAt = initialPlaybackTime(now);
    let hiddenAt = document.hidden ? now : null;
    let timer;
    let attempt = 0;
    let inPlayback = false;
    let started = false;
    let stopped = false;

    function schedule() {
      clearTimeout(timer);
      if (stopped || hiddenAt !== null || document.hidden || inPlayback) return;
      timer = setTimeout(() => {
        if (stopped || document.hidden) return;
        inPlayback = true;
        started = false;
        video.currentTime = 0;
        play();
      }, Math.max(0, nextAt - Date.now()));
    }

    async function play() {
      const currentAttempt = ++attempt;
      try {
        await video.play();
      } catch {
        if (currentAttempt === attempt && !document.hidden) stop();
      }
    }

    function showVideo() {
      if (stopped || !inPlayback || document.hidden) return;
      if (!started) {
        started = true;
        const start = Date.now();
        nextAt = start + playbackInterval;
        try {
          sessionStorage.setItem(lastPlaybackKey, String(start));
        } catch {
          // The current tab still keeps its schedule in memory.
        }
      }
      setPlaying(true);
    }

    function finish() {
      if (stopped) return;
      ++attempt;
      inPlayback = false;
      setPlaying(false);
      schedule();
    }

    function visibilityChanged() {
      if (stopped) return;
      if (document.hidden) {
        hiddenAt ??= Date.now();
        clearTimeout(timer);
        ++attempt;
        video.pause();
        setPlaying(false);
      } else if (hiddenAt !== null) {
        nextAt += Date.now() - hiddenAt;
        hiddenAt = null;
        if (inPlayback && !video.ended) play();
        else finish();
      }
    }

    function dispose() {
      stopped = true;
      ++attempt;
      clearTimeout(timer);
      video.pause();
    }

    function stop() {
      dispose();
      setPlaying(false);
    }

    video.addEventListener("playing", showVideo);
    video.addEventListener("ended", finish);
    video.addEventListener("error", stop);
    document.addEventListener("visibilitychange", visibilityChanged);
    schedule();
    return () => {
      dispose();
      video.removeEventListener("playing", showVideo);
      video.removeEventListener("ended", finish);
      video.removeEventListener("error", stop);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [reducedMotion]);

  return (
    <Link to="/" aria-label="다가치 홈" className="logo animated-logo">
      <img src={poster} alt="다가치 홈" width={480} height={240} />
      {!reducedMotion && (
        <video
          ref={videoRef}
          className={playing ? "animated-logo-playing" : undefined}
          aria-hidden="true"
          muted
          playsInline
          preload="auto"
          poster={poster}
          width={480}
          height={240}
        >
          <source src={`${logoDirectory}dagachi-logo.webm`} type="video/webm" />
          <source src={`${logoDirectory}dagachi-logo.mp4`} type="video/mp4" />
        </video>
      )}
    </Link>
  );
}

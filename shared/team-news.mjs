import { feedbackForViewer } from "./team-feedback.mjs";

export function teamNews(team, viewer) {
  const news = {};
  function add(tab, time) {
    if (time && (!news[tab] || time > news[tab])) news[tab] = time;
  }
  for (const activity of team.activities ?? []) {
    if (activity.authorId !== viewer.member_id) add("activity", activity.createdAt);
  }
  if (viewer.kind !== "professor") {
    for (const feedback of feedbackForViewer(team, viewer)) add("feedback", feedback.createdAt);
    for (const task of team.tasks ?? []) {
      if (viewer.kind === "leader" && task.review?.status === "pending")
        add("today", task.review.requestedAt);
      if (task.assigneeId === viewer.member_id) {
        add("today", task.assignedAt);
        add("today", task.review?.reviewedAt);
      }
    }
  }
  if (viewer.kind === "leader") {
    for (const request of Object.values(team.professorRequests ?? {})) {
      if (request.status === "pending") add("invite", request.createdAt);
    }
  }
  return news;
}

export function unreadTopics(news = {}, seen = {}) {
  return Object.keys(news).filter((topic) => !seen[topic] || news[topic] > seen[topic]);
}

export function meetingDates(team) {
  return team.meetings ?? (team.meeting ? [team.meeting] : []);
}

export function nextMeetingDate(team, today) {
  return meetingDates(team).filter((date) => date >= today).sort()[0] ?? "";
}

export function completedTaskTime(task) {
  if (task.status !== "done") return null;
  const approvalTime = task.review?.status === "approved" ? task.review.reviewedAt : null;
  return [task.completedAt, approvalTime].find((value) =>
    typeof value === "string" && Number.isFinite(Date.parse(value))) ?? null;
}

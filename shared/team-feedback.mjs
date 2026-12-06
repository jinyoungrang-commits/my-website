export function feedbackForViewer(team, viewer) {
  const feedback = team.feedback ?? [];
  if (viewer.kind === "professor") return feedback;
  if (!viewer.member_id) return [];
  return feedback.filter((item) => {
    if (Object.hasOwn(item, "recipientId")) return item.recipientId === viewer.member_id;
    return !Object.hasOwn(item, "targetName") && !Object.hasOwn(item, "activityTitle");
  });
}

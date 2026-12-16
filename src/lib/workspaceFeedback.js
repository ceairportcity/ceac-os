export function workTimeout(error) {
  return /statement timeout|timed? ?out|timeout exceeded/i.test(error?.message || "");
}

export function workforceWarning(errors) {
  const failed = Object.keys(errors);
  return failed.length ? "Could not load " + failed.join(", ") + ". Retry to refresh these records." : null;
}

export function leaveBalanceLabel(balance, working = false) {
  const days = balance?.available_days;
  if (!balance?.balance_available || days == null || days === "") return "Unavailable";
  return days + (working ? " working " : " ") + (Number(days) === 1 ? "day" : "days");
}

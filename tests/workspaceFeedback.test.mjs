import test from "node:test";
import assert from "node:assert/strict";
import { leaveBalanceLabel, workforceWarning, workTimeout } from "../src/lib/workspaceFeedback.js";
import { tabStop } from "../src/experience-v2/components/tabNavigation.js";

test("unverified leave balances do not imply an entitlement or zero", () => {
  for (const value of [null, {}, {balance_available: false, available_days: 10},
    {balance_available: true, available_days: null}]) {
    assert.equal(leaveBalanceLabel(value, true), "Unavailable");
  }
  const balance = days => ({balance_available:true, available_days:days});
  assert.equal(leaveBalanceLabel(balance(0)), "0 days");
  assert.equal(leaveBalanceLabel(balance(1), true), "1 working day");
  assert.equal(leaveBalanceLabel(balance(3.75), true), "3.75 working days");
});

test("workforce alert identifies only missing sections without exposing database messages", () => {
  assert.equal(workforceWarning({}), null);
  assert.equal(workforceWarning({sessions:"internal error", leave:"unavailable"}),
    "Could not load sessions, leave. Retry to refresh these records.");
});

test("permission failures are distinct from timeouts", () => {
  assert.equal(workTimeout({message:"canceling statement due to statement timeout"}),true);
  assert.equal(workTimeout({message:"permission denied"}),false);
  assert.equal(workTimeout({message:"Request timed out"}),true);
});

test("tab stop follows enabled selection or first usable tab", () => {
  assert.equal(tabStop([["one","One"],["two","Two"]],"two"),1);
  const list=[{value:"one",disabled:true},{value:"two"},{value:"three"}];
  assert.equal(tabStop(list,"one"),1);
  assert.equal(tabStop(list,"missing"),1);
  assert.equal(tabStop(list,"three"),2);
  assert.equal(tabStop([],null),-1);
});

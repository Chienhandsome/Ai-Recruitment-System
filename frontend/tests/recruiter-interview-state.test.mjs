import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/components/recruiter/interviews/recruiter-interview-state.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const exports = {};
runInNewContext(compiled, { exports });
const { recruiterInterviewState } = exports;

const scheduledAt = '2026-11-10T09:00:00Z';
const start = Date.parse(scheduledAt);
const end = start + 30 * 60_000;
const interview = { scheduledAt, durationMinutes: 30, status: 'SCHEDULED', type: 'ONLINE' };

test('an upcoming online interview prompts for a link, while an in-window link can be opened', () => {
  assert.equal(recruiterInterviewState(interview, start - 1).needsMeetingLink, true);
  const withLink = { ...interview, locationOrLink: 'https://meet.google.com/abc' };
  assert.equal(recruiterInterviewState(withLink, start - 1).canJoin, false);
  assert.equal(recruiterInterviewState(withLink, start).canJoin, true);
});

test('an elapsed appointment the candidate accepted needs a result without assuming they were absent', () => {
  const state = recruiterInterviewState({ ...interview, candidateResponse: 'ACCEPTED' }, end);
  assert.equal(state.needsResult, true);
  assert.equal(state.unconfirmed, false);
  assert.equal(state.noShow, false);
  assert.equal(state.needsMeetingLink, false);
  assert.equal(state.canJoin, false);
});

test('an elapsed appointment the candidate never accepted cannot be scored', () => {
  for (const candidateResponse of [undefined, 'PENDING']) {
    const state = recruiterInterviewState({ ...interview, candidateResponse }, end);
    assert.equal(state.needsResult, false);
    assert.equal(state.unconfirmed, true);
    assert.equal(state.active, false);
  }
  // Before the time it is simply an upcoming appointment.
  const upcoming = recruiterInterviewState({ ...interview, candidateResponse: 'PENDING' }, start - 1);
  assert.equal(upcoming.unconfirmed, false);
  assert.equal(upcoming.active, true);
});

test('a reschedule request stays actionable after the old time, while a cancelled request is closed', () => {
  const requested = { ...interview, status: 'RESCHEDULED', candidateResponse: 'RESCHEDULE_REQUESTED' };
  assert.equal(recruiterInterviewState(requested, end).reschedule, true);
  assert.equal(recruiterInterviewState(requested, end).needsResult, false);
  assert.equal(recruiterInterviewState({ ...requested, status: 'CANCELLED' }, end).reschedule, false);
});

test('completed interviews and recorded no-shows do not reopen for scoring', () => {
  const completed = recruiterInterviewState({ ...interview, status: 'COMPLETED' }, end);
  const noShow = recruiterInterviewState({ ...interview, round: { status: 'NO_SHOW' } }, end);
  assert.equal(completed.closed, true);
  assert.equal(completed.needsResult, false);
  assert.equal(noShow.noShow, true);
  assert.equal(noShow.needsResult, false);
});

test('saved feedback awaiting a round decision can still be finalized', () => {
  const state = recruiterInterviewState({
    ...interview,
    status: 'COMPLETED',
    score: 80,
    round: { status: 'AWAITING_REVIEW' },
  }, end);
  assert.equal(state.needsResult, true);
  assert.equal(state.active, false);
});

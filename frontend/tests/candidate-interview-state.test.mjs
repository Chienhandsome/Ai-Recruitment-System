import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/candidate-interview-state.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const stateModule = { exports: {} };
runInNewContext(compiled, { exports: stateModule.exports });
const { getCandidateAiInterviewStatus, getCandidateInterviewState } = stateModule.exports;

const scheduledAt = '2026-11-10T09:00:00Z';
const start = Date.parse(scheduledAt);
const end = start + 30 * 60_000;
const interview = {
  scheduledAt,
  durationMinutes: 30,
  status: 'SCHEDULED',
  candidateResponse: 'ACCEPTED',
};

test('unfinished AI sessions expire at the deadline even when the stored status is stale', () => {
  for (const status of ['CREATED', 'IN_PROGRESS']) {
    const session = { status, expiresAt: scheduledAt };
    assert.equal(getCandidateAiInterviewStatus(session, start - 1), status);
    assert.equal(getCandidateAiInterviewStatus(session, start), 'EXPIRED');
  }
});

test('elapsed deadlines preserve recorded AI completion and termination', () => {
  for (const status of ['COMPLETED', 'TERMINATED']) {
    assert.equal(getCandidateAiInterviewStatus({ status, expiresAt: scheduledAt }, end), status);
  }
  assert.equal(getCandidateAiInterviewStatus({ status: 'EXPIRED', expiresAt: scheduledAt }, start - 1), 'EXPIRED');
});

test('calendar export stops at the start time and the join action stops at the end', () => {
  assert.equal(getCandidateInterviewState(interview, start - 1).canAddToCalendar, true);
  assert.equal(getCandidateInterviewState(interview, start).canAddToCalendar, false);
  assert.equal(getCandidateInterviewState(interview, end - 1).canJoin, true);
  const state = getCandidateInterviewState(interview, end);
  assert.equal(state.canJoin, false);
  assert.equal(state.inHistory, true);
});

test('finished and cancelled rounds go to history even when the scheduled time is in the future', () => {
  for (const status of ['COMPLETED', 'CANCELLED']) {
    const state = getCandidateInterviewState({ ...interview, status }, start - 1);
    assert.equal(state.inHistory, true);
    assert.equal(state.canAddToCalendar, false);
    assert.equal(state.canRespond, false);
  }
});

test('an interview still marked in progress remains joinable after its planned end', () => {
  const state = getCandidateInterviewState({ ...interview, status: 'IN_PROGRESS' }, end);
  assert.equal(state.inHistory, false);
  assert.equal(state.canJoin, true);
  assert.equal(state.canRespond, false);
});

test('a no-show eligible for rescheduling and a pending reschedule stay visible', () => {
  const noShow = getCandidateInterviewState({
    ...interview,
    status: 'RESCHEDULED',
    candidateResponse: 'PENDING',
    round: { status: 'NO_SHOW' },
  }, end);
  assert.equal(noShow.inHistory, false);
  assert.equal(noShow.canRespond, true);
  assert.equal(noShow.canAddToCalendar, false);

  const pending = getCandidateInterviewState({
    ...interview,
    status: 'RESCHEDULED',
    candidateResponse: 'RESCHEDULE_REQUESTED',
  }, end);
  assert.equal(pending.inHistory, false);
  assert.equal(pending.canRespond, false);
  assert.equal(pending.canJoin, false);
});

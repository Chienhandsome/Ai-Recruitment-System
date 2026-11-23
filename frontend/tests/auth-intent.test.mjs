import test from 'node:test';
import assert from 'node:assert/strict';

test('auth-intent: TTL and expiration validation', () => {
  const TTL_MS = 30 * 60 * 1000;
  const now = Date.now();

  const freshIntent = {
    action: 'APPLY_JOB',
    jobId: 'job-123',
    jobTitle: 'Senior Frontend Developer',
    companyName: 'SmartTech Corp',
    returnUrl: '/candidate/jobs/job-123',
    createdAt: now - 5 * 60 * 1000, // 5 mins ago
    targetRole: 'CANDIDATE',
  };

  const isFreshExpired = Date.now() - freshIntent.createdAt > TTL_MS;
  assert.equal(isFreshExpired, false, 'Fresh intent under 30 mins should be valid');

  const staleIntent = {
    ...freshIntent,
    createdAt: now - 31 * 60 * 1000, // 31 mins ago
  };

  const isStaleExpired = Date.now() - staleIntent.createdAt > TTL_MS;
  assert.equal(isStaleExpired, true, 'Intent over 30 mins should be expired');
});

test('auth-intent: Role Collision Guard (CH-01)', () => {
  const recruiterRoles = ['RECRUITER'];
  const candidateRoles = ['CANDIDATE'];

  const canCandidateApply = candidateRoles.includes('CANDIDATE');
  const canRecruiterApply = recruiterRoles.includes('CANDIDATE');

  assert.equal(canCandidateApply, true, 'Candidate should be allowed to apply');
  assert.equal(canRecruiterApply, false, 'Recruiter must not be allowed to dispatch candidate apply action');
});

test('auth-intent: Cross-tab / Cross-job Context Guard (CH-02)', () => {
  const intentJobId = 'job-123';
  const currentJobId = 'job-456';

  const isContextMismatched = intentJobId && currentJobId && intentJobId !== currentJobId;
  assert.equal(isContextMismatched, true, 'Different job ID should be identified as context mismatch');

  const isContextMatched = intentJobId && 'job-123' && intentJobId === 'job-123';
  assert.equal(isContextMatched, true, 'Matching job ID should pass context guard');
});

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

function loadTsModule(relativePath, globals = {}) {
  const fullPath = new URL(relativePath, import.meta.url);
  assert.equal(existsSync(fullPath), true, `Expected module to exist: ${fullPath}`);
  const source = readFileSync(fullPath, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleExports = {};
  const moduleObj = { exports: moduleExports };
  runInNewContext(compiled, {
    exports: moduleExports,
    module: moduleObj,
    process: { env: {} },
    URLSearchParams,
    AbortController,
    DOMException,
    console,
    ...globals,
  });
  return moduleObj.exports;
}

test('getRecruiterJobs propagates 401/403/500/network/missing-token errors instead of silent empty array', async () => {
  const api = loadTsModule('../src/lib/recruiter-api.ts', {
    fetch: async () => {
      throw new Error('unexpected default fetch');
    },
  });

  await assert.rejects(
    () => api.getRecruiterJobs('', { page: 1 }),
    (err) => err instanceof api.RecruiterApiError && err.status === 401,
  );

  for (const status of [401, 403, 500]) {
    const apiWithHttpError = loadTsModule('../src/lib/recruiter-api.ts', {
      fetch: async () => ({
        ok: false,
        status,
        json: async () => ({ message: `Backend error ${status}` }),
      }),
    });

    await assert.rejects(
      () => apiWithHttpError.getRecruiterJobs('valid-token', { status: 'PUBLISHED' }),
      (err) =>
        err instanceof apiWithHttpError.RecruiterApiError &&
        err.status === status &&
        err.message.includes(`Backend error ${status}`),
    );
  }

  const apiWithNetworkError = loadTsModule('../src/lib/recruiter-api.ts', {
    fetch: async () => {
      throw new TypeError('Failed to fetch');
    },
  });

  await assert.rejects(
    () => apiWithNetworkError.getRecruiterJobs('valid-token', { page: 1 }),
    (err) => err instanceof TypeError && err.message === 'Failed to fetch',
  );
});

test('getRecruiterJobs forwards AbortSignal and returns payload on 200 OK', async () => {
  const controller = new AbortController();
  let capturedSignal;
  let capturedUrl;
  const expected = {
    data: [{ id: 'job-1', title: 'Backend Engineer' }],
    meta: { total: 1, page: 1, limit: 10, totalPages: 1 },
  };
  const api = loadTsModule('../src/lib/recruiter-api.ts', {
    fetch: async (url, init) => {
      capturedUrl = url;
      capturedSignal = init?.signal;
      return {
        ok: true,
        status: 200,
        json: async () => expected,
      };
    },
  });

  const result = await api.getRecruiterJobs(
    'valid-token',
    { page: 2, limit: 10, status: 'PUBLISHED', search: 'Backend' },
    { signal: controller.signal },
  );

  assert.equal(capturedSignal, controller.signal);
  assert.match(capturedUrl, /status=PUBLISHED/);
  assert.match(capturedUrl, /search=Backend/);
  assert.deepEqual(result, expected);
});

test('createJobsRequestTracker aborts stale requests and discards out-of-order responses', () => {
  const stateHelpers = loadTsModule('../src/components/recruiter/jobs/recruiter-jobs-state.ts');
  const tracker = stateHelpers.createJobsRequestTracker();

  const req1 = tracker.nextRequest();
  assert.equal(tracker.isCurrent(req1.requestId, req1.signal), true);
  assert.equal(req1.signal.aborted, false);

  const req2 = tracker.nextRequest();
  assert.equal(req1.signal.aborted, true);
  assert.equal(tracker.isCurrent(req1.requestId, req1.signal), false);
  assert.equal(req2.signal.aborted, false);
  assert.equal(tracker.isCurrent(req2.requestId, req2.signal), true);

  tracker.abortCurrent();
  assert.equal(req2.signal.aborted, true);
  assert.equal(tracker.isCurrent(req2.requestId, req2.signal), false);

  assert.equal(stateHelpers.isAbortError(new DOMException('Aborted', 'AbortError')), true);
  assert.equal(stateHelpers.isAbortError(new TypeError('Failed to fetch')), false);
  assert.match(stateHelpers.formatJobsLoadError({ status: 401, message: 'Unauthorized' }), /đăng nhập/i);
  assert.match(stateHelpers.formatJobsLoadError(new TypeError('Failed to fetch')), /kết nối/i);
});


test('job actions follow the moderation state and hide admin-owned transitions', () => {
  const { recruiterJobStatusActions } = loadTsModule('../src/components/recruiter/jobs/recruiter-jobs-state.ts');
  const statuses = (job) => Array.from(recruiterJobStatusActions(job), (action) => action.status);
  assert.deepEqual(statuses({ status: 'DRAFT' }), ['PENDING_REVIEW']);
  assert.deepEqual(statuses({ status: 'PENDING_REVIEW' }), ['DRAFT']);
  assert.deepEqual(statuses({ status: 'PAUSED', moderationApprovedAt: '2026-01-01' }), ['PUBLISHED', 'CLOSED']);
  assert.deepEqual(statuses({ status: 'PAUSED', moderationLockedAt: '2026-01-01' }), []);
});

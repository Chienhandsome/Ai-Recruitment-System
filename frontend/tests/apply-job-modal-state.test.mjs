import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const stateSource = readFileSync(
  new URL('../src/lib/apply-job-modal-state.ts', import.meta.url),
  'utf8',
);
const compiledState = ts.transpileModule(stateSource, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

const stateModule = { exports: {} };
runInNewContext(compiledState, {
  module: stateModule,
  exports: stateModule.exports,
  Date,
  Error,
  setTimeout,
  clearTimeout,
});

const {
  RESUME_POLL_INTERVAL_MS,
  RESUME_PARSING_TIMEOUT_MS,
  MAX_CONSECUTIVE_POLL_FAILURES,
  INITIAL_UPLOADED_CV_STATE,
  mapResumeStatusToUploadedCvState,
  getEffectiveResumeId,
  canSubmitApplication,
  getApplySubmitDisabledReason,
  createResumeStatusPoller,
} = stateModule.exports;

const existingParsedResumes = [
  { id: 'resume-existing-1', originalFileName: 'existing-cv.pdf', parsingStatus: 'PARSED' },
];

function createFakeTimers(initialNow = 1_000_000) {
  let now = initialNow;
  let nextId = 1;
  const scheduled = new Map();

  return {
    timers: {
      setTimeout: (fn, ms) => {
        const id = nextId++;
        scheduled.set(id, { fn, ms, runAt: now + ms });
        return id;
      },
      clearTimeout: (id) => {
        scheduled.delete(id);
      },
      now: () => now,
    },
    advanceBy: (ms) => {
      now += ms;
    },
    pendingCount: () => scheduled.size,
    getNextDelay: () => {
      const first = scheduled.values().next().value;
      return first ? first.ms : null;
    },
    flushNextTimer: async () => {
      const entry = scheduled.entries().next().value;
      if (!entry) return false;
      const [id, task] = entry;
      scheduled.delete(id);
      now = Math.max(now, task.runAt);
      task.fn();
      for (let i = 0; i < 10; i++) await Promise.resolve();
      return true;
    },
  };
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('disables submit during uploading, processing (PENDING/PROCESSING), and failed upload states even if an existing CV was selected', () => {
  const uploadingState = {
    phase: 'uploading',
    resumeId: null,
    fileName: 'new-cv.pdf',
    errorMessage: null,
  };
  assert.equal(
    canSubmitApplication({
      token: 'token-123',
      loadingProfile: false,
      isSubmitting: false,
      uploadedCv: uploadingState,
      existingResumes: existingParsedResumes,
      selectedResumeId: 'resume-existing-1',
    }),
    false,
  );
  assert.equal(
    getEffectiveResumeId({
      uploadedCv: uploadingState,
      existingResumes: existingParsedResumes,
      selectedResumeId: 'resume-existing-1',
    }),
    null,
  );

  for (const parsingStatus of ['PENDING', 'PROCESSING']) {
    const processingState = mapResumeStatusToUploadedCvState(
      {
        id: 'resume-new-1',
        originalFileName: 'new-cv.pdf',
        parsingStatus,
        parsingErrorMessage: null,
      },
      'new-cv.pdf',
    );
    assert.equal(processingState.phase, 'processing');
    assert.equal(
      canSubmitApplication({
        token: 'token-123',
        loadingProfile: false,
        isSubmitting: false,
        uploadedCv: processingState,
        existingResumes: existingParsedResumes,
        selectedResumeId: 'resume-existing-1',
      }),
      false,
    );
  }

  const failedState = mapResumeStatusToUploadedCvState(
    {
      id: 'resume-new-1',
      originalFileName: 'broken-cv.pdf',
      parsingStatus: 'FAILED',
      parsingErrorMessage: 'PDF corrupted',
    },
    'broken-cv.pdf',
  );
  assert.equal(failedState.phase, 'failed');
  assert.equal(failedState.errorMessage, 'PDF corrupted');
  assert.equal(
    canSubmitApplication({
      token: 'token-123',
      loadingProfile: false,
      isSubmitting: false,
      uploadedCv: failedState,
      existingResumes: existingParsedResumes,
      selectedResumeId: 'resume-existing-1',
    }),
    false,
  );
});

test('enables submit only when newly uploaded CV reaches PARSED or when switching back to an existing PARSED CV', () => {
  const parsedState = mapResumeStatusToUploadedCvState(
    {
      id: 'resume-new-2',
      originalFileName: 'ready-cv.pdf',
      parsingStatus: 'PARSED',
      parsingErrorMessage: null,
    },
    'ready-cv.pdf',
  );
  assert.equal(parsedState.phase, 'parsed');
  assert.equal(
    canSubmitApplication({
      token: 'token-123',
      loadingProfile: false,
      isSubmitting: false,
      uploadedCv: parsedState,
      existingResumes: existingParsedResumes,
      selectedResumeId: 'resume-existing-1',
    }),
    true,
  );
  assert.equal(
    getEffectiveResumeId({
      uploadedCv: parsedState,
      existingResumes: existingParsedResumes,
      selectedResumeId: 'resume-existing-1',
    }),
    'resume-new-2',
  );

  // Switching back to an existing PARSED CV resets uploadedCv to INITIAL_UPLOADED_CV_STATE
  assert.equal(
    canSubmitApplication({
      token: 'token-123',
      loadingProfile: false,
      isSubmitting: false,
      uploadedCv: INITIAL_UPLOADED_CV_STATE,
      existingResumes: existingParsedResumes,
      selectedResumeId: 'resume-existing-1',
    }),
    true,
  );
  assert.equal(
    getEffectiveResumeId({
      uploadedCv: INITIAL_UPLOADED_CV_STATE,
      existingResumes: existingParsedResumes,
      selectedResumeId: 'resume-existing-1',
    }),
    'resume-existing-1',
  );
});

test('allows applying with the profile alone, but not with a selected CV that is not PARSED', () => {
  // No CV at all: the candidate applies with their profile.
  assert.equal(
    canSubmitApplication({
      token: 'token-123',
      loadingProfile: false,
      isSubmitting: false,
      uploadedCv: INITIAL_UPLOADED_CV_STATE,
      existingResumes: [],
      selectedResumeId: null,
    }),
    true,
  );
  assert.equal(
    getApplySubmitDisabledReason({
      loadingProfile: false,
      isSubmitting: false,
      uploadedCv: INITIAL_UPLOADED_CV_STATE,
      existingResumes: [],
      selectedResumeId: null,
    }),
    null,
  );
  assert.equal(
    canSubmitApplication({
      token: 'token-123',
      loadingProfile: false,
      isSubmitting: false,
      uploadedCv: INITIAL_UPLOADED_CV_STATE,
      existingResumes: [{ id: 'r1', parsingStatus: 'PROCESSING' }],
      selectedResumeId: 'r1',
    }),
    false,
  );
  assert.ok(
    getApplySubmitDisabledReason({
      loadingProfile: false,
      isSubmitting: false,
      uploadedCv: INITIAL_UPLOADED_CV_STATE,
      existingResumes: [{ id: 'r1', parsingStatus: 'PROCESSING' }],
      selectedResumeId: 'r1',
    }),
  );
});

test('poller polls every 3000ms through PENDING -> PROCESSING -> PARSED and stops cleanly', async () => {
  const clock = createFakeTimers();
  const poller = createResumeStatusPoller(clock.timers);
  const statuses = [
    { id: 'r-1', originalFileName: 'cv.pdf', parsingStatus: 'PENDING', parsingErrorMessage: null },
    { id: 'r-1', originalFileName: 'cv.pdf', parsingStatus: 'PROCESSING', parsingErrorMessage: null },
    { id: 'r-1', originalFileName: 'cv.pdf', parsingStatus: 'PARSED', parsingErrorMessage: null },
  ];
  const states = [];
  let parsedStatus = null;
  let calls = 0;

  poller.start({
    resumeId: 'r-1',
    fileName: 'cv.pdf',
    fetchStatus: async () => statuses[calls++],
    onStateChange: (s) => states.push(s),
    onParsed: (s) => {
      parsedStatus = s;
    },
  });

  assert.equal(poller.hasActiveTimer(), true);
  assert.equal(clock.getNextDelay(), RESUME_POLL_INTERVAL_MS);

  await clock.flushNextTimer();
  assert.equal(states.at(-1).phase, 'processing');
  assert.equal(poller.hasActiveTimer(), true);

  await clock.flushNextTimer();
  assert.equal(states.at(-1).phase, 'processing');
  assert.equal(poller.hasActiveTimer(), true);

  await clock.flushNextTimer();
  assert.equal(states.at(-1).phase, 'parsed');
  assert.equal(parsedStatus?.id, 'r-1');
  assert.equal(poller.hasActiveTimer(), false);
  assert.equal(clock.pendingCount(), 0);
});

test('poller transitions to failed state on FAILED and SUPERSEDED and stops polling', async () => {
  for (const terminal of ['FAILED', 'SUPERSEDED']) {
    const clock = createFakeTimers();
    const poller = createResumeStatusPoller(clock.timers);
    const states = [];
    let failedMsg = null;

    poller.start({
      resumeId: 'r-2',
      fileName: 'cv.pdf',
      fetchStatus: async () => ({
        id: 'r-2',
        originalFileName: 'cv.pdf',
        parsingStatus: terminal,
        parsingErrorMessage: terminal === 'FAILED' ? 'Unreadable PDF' : null,
      }),
      onStateChange: (s) => states.push(s),
      onFailed: (msg) => {
        failedMsg = msg;
      },
    });

    await clock.flushNextTimer();
    assert.equal(states.at(-1).phase, 'failed');
    assert.ok(failedMsg);
    assert.equal(poller.hasActiveTimer(), false);
  }
});

test('poller caps consecutive errors at 3 and recovers from transient failures', async () => {
  // Recovery case: 2 errors then PARSED
  const recoveryClock = createFakeTimers();
  const recoveryPoller = createResumeStatusPoller(recoveryClock.timers);
  let attempt = 0;
  let finalState = null;

  recoveryPoller.start({
    resumeId: 'r-3',
    fileName: 'cv.pdf',
    fetchStatus: async () => {
      attempt += 1;
      if (attempt < 3) throw new Error('Network glitch');
      return { id: 'r-3', originalFileName: 'cv.pdf', parsingStatus: 'PARSED', parsingErrorMessage: null };
    },
    onStateChange: (s) => {
      finalState = s;
    },
  });

  await recoveryClock.flushNextTimer();
  await recoveryClock.flushNextTimer();
  await recoveryClock.flushNextTimer();
  assert.equal(finalState?.phase, 'parsed');
  assert.equal(recoveryClock.pendingCount(), 0);

  // Cap case: MAX_CONSECUTIVE_POLL_FAILURES consecutive errors
  const failClock = createFakeTimers();
  const failPoller = createResumeStatusPoller(failClock.timers);
  const failStates = [];
  let failedCallbackMsg = null;

  failPoller.start({
    resumeId: 'r-4',
    fileName: 'cv.pdf',
    fetchStatus: async () => {
      throw new Error('Server unreachable');
    },
    onStateChange: (s) => failStates.push(s),
    onFailed: (msg) => {
      failedCallbackMsg = msg;
    },
  });

  for (let i = 0; i < MAX_CONSECUTIVE_POLL_FAILURES; i++) {
    await failClock.flushNextTimer();
  }
  assert.equal(failStates.at(-1)?.phase, 'failed');
  assert.equal(failedCallbackMsg, 'Server unreachable');
  assert.equal(failClock.pendingCount(), 0);
});

test('poller fails with timeout after 10 minutes without completion', async () => {
  const clock = createFakeTimers(0);
  const poller = createResumeStatusPoller(clock.timers);
  const states = [];
  let failedMsg = null;

  poller.start({
    resumeId: 'r-timeout',
    fileName: 'cv.pdf',
    fetchStatus: async () => ({
      id: 'r-timeout',
      originalFileName: 'cv.pdf',
      parsingStatus: 'PROCESSING',
      parsingErrorMessage: null,
    }),
    onStateChange: (s) => states.push(s),
    onFailed: (msg) => {
      failedMsg = msg;
    },
  });

  clock.advanceBy(RESUME_PARSING_TIMEOUT_MS);
  await clock.flushNextTimer();
  assert.equal(states.at(-1)?.phase, 'failed');
  assert.ok(failedMsg?.includes('10 phút'));
  assert.equal(clock.pendingCount(), 0);
});

test('generation guard discards stale responses on cancel (close/unmount/switch) and on new upload', async () => {
  const clock = createFakeTimers();
  const poller = createResumeStatusPoller(clock.timers);
  const req1 = deferred();
  const states = [];

  poller.start({
    resumeId: 'r-old',
    fileName: 'old.pdf',
    fetchStatus: () => req1.promise,
    onStateChange: (s) => states.push(s),
  });

  await clock.flushNextTimer();
  // User closes modal or switches back to existing CV while request is in flight
  poller.cancel();
  assert.equal(clock.pendingCount(), 0);

  req1.resolve({
    id: 'r-old',
    originalFileName: 'old.pdf',
    parsingStatus: 'PARSED',
    parsingErrorMessage: null,
  });
  for (let i = 0; i < 10; i++) await Promise.resolve();
  assert.equal(states.length, 0);

  // Starting a new poll supersedes an earlier in-flight poll
  const reqOld = deferred();
  const reqNew = deferred();
  poller.start({
    resumeId: 'r-first',
    fileName: 'first.pdf',
    fetchStatus: () => reqOld.promise,
    onStateChange: (s) => states.push(s),
  });
  await clock.flushNextTimer();

  poller.start({
    resumeId: 'r-second',
    fileName: 'second.pdf',
    fetchStatus: () => reqNew.promise,
    onStateChange: (s) => states.push(s),
  });
  await clock.flushNextTimer();

  reqOld.resolve({
    id: 'r-first',
    originalFileName: 'first.pdf',
    parsingStatus: 'PARSED',
    parsingErrorMessage: null,
  });
  reqNew.resolve({
    id: 'r-second',
    originalFileName: 'second.pdf',
    parsingStatus: 'PROCESSING',
    parsingErrorMessage: null,
  });
  for (let i = 0; i < 10; i++) await Promise.resolve();

  assert.equal(states.length, 1);
  assert.equal(states[0].resumeId, 'r-second');
  assert.equal(states[0].phase, 'processing');
  poller.cancel();
});

test('ApplyJobModal component wires polling UI states and disables submit until CV is PARSED', async () => {
  const modalSource = readFileSync(
    new URL('../src/components/candidate/ApplyJobModal.tsx', import.meta.url),
    'utf8',
  );
  const compiledModal = ts.transpileModule(modalSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  const clock = createFakeTimers();
  const componentStateModule = { exports: {} };
  runInNewContext(compiledState, {
    module: componentStateModule,
    exports: componentStateModule.exports,
    Date,
    Error,
    setTimeout: clock.timers.setTimeout,
    clearTimeout: clock.timers.clearTimeout,
  });

  let states = [];
  const refs = [];
  const effects = [];
  const uploadDeferred = deferred();
  const pollDeferreds = [];
  const appliedPayloads = [];
  const jsx = (type, props) => ({ type, props });

  function findNodes(node, predicate, out = []) {
    if (Array.isArray(node)) {
      for (const child of node) findNodes(child, predicate, out);
      return out;
    }
    if (!node || typeof node !== 'object') return out;
    if (predicate(node)) out.push(node);
    if (node.props?.children !== undefined) {
      findNodes(node.props.children, predicate, out);
    }
    return out;
  }

  function extractText(node) {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(extractText).join(' ');
    if (!node || typeof node !== 'object') return '';
    return extractText(node.props?.children);
  }

  const componentModule = { exports: {} };
  const sandbox = {
    module: componentModule,
    exports: componentModule.exports,
    Date,
    Error,
    setTimeout: clock.timers.setTimeout,
    clearTimeout: clock.timers.clearTimeout,
    require: (name) => {
      if (name === 'react') {
        return {
          default: {},
          useState: (initial) => {
            const idx = stateCursor++;
            if (!(idx in states)) states[idx] = initial;
            return [
              states[idx],
              (val) => {
                states[idx] = typeof val === 'function' ? val(states[idx]) : val;
              },
            ];
          },
          useRef: (initial) => {
            const idx = refCursor++;
            return (refs[idx] ??= { current: initial });
          },
          useEffect: (fn, deps) => {
            effects.push({ fn, deps });
          },
        };
      }
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
      if (name === 'lucide-react') {
        return new Proxy({}, { get: (_t, prop) => String(prop) });
      }
      if (name === 'sonner') {
        return { toast: { success: () => {}, error: () => {}, info: () => {} } };
      }
      if (name === '@/lib/supabase/client') {
        return {
          createClient: () => ({
            auth: {
              getSession: async () => ({
                data: { session: { access_token: 'tok-1' } },
              }),
            },
          }),
        };
      }
      if (name === '@/lib/auth-api') {
        return {
          getCurrentProfile: async () => ({
            fullName: 'Nguyen Van A',
            email: 'a@example.com',
            candidateProfile: { primaryResumeId: null },
          }),
        };
      }
      if (name === '@/lib/candidate-api') {
        return {
          getMyResumes: async () => existingParsedResumes,
          uploadResume: () => uploadDeferred.promise,
          getResumeStatus: () => {
            const d = deferred();
            pollDeferreds.push(d);
            return d.promise;
          },
          applyForJob: async (_tok, _jobId, resumeId) => {
            appliedPayloads.push(resumeId);
            return { message: 'OK', applicationId: 'app-1', evaluationStatus: 'QUEUED' };
          },
        };
      }
      if (name === '@/lib/apply-job-modal-state') {
        return componentStateModule.exports;
      }
      throw new Error(`Unexpected import in ApplyJobModal.tsx: ${name}`);
    },
  };

  runInNewContext(compiledModal, sandbox);

  let stateCursor = 0;
  let refCursor = 0;
  const renderModal = () => {
    stateCursor = 0;
    refCursor = 0;
    effects.length = 0;
    return componentModule.exports.ApplyJobModal({
      isOpen: true,
      onClose: () => {},
      jobId: 'job-1',
      jobTitle: 'Backend Engineer',
      companyName: 'SmartRecruit',
      onSuccess: () => {},
    });
  };

  renderModal();
  const cleanups = effects.map((e) => e.fn());
  for (let i = 0; i < 12; i++) await Promise.resolve();

  let tree = renderModal();
  let submitBtn = findNodes(tree, (n) => n.type === 'button' && n.props?.type === 'submit')[0];
  assert.equal(submitBtn.props.disabled, false);

  const fileInput = findNodes(tree, (n) => n.type === 'input' && n.props?.type === 'file')[0];
  const uploadPromise = fileInput.props.onChange({
    target: { files: [{ name: 'my-new-cv.pdf', type: 'application/pdf', size: 1024 }] },
  });

  // Uploading state disables submit
  tree = renderModal();
  submitBtn = findNodes(tree, (n) => n.type === 'button' && n.props?.type === 'submit')[0];
  assert.equal(submitBtn.props.disabled, true);

  uploadDeferred.resolve({
    id: 'resume-uploaded-99',
    originalFileName: 'my-new-cv.pdf',
    parsingStatus: 'PROCESSING',
    createdAt: new Date().toISOString(),
  });
  await uploadPromise;

  // Processing state renders "Đang phân tích CV bằng AI..." and keeps submit disabled
  tree = renderModal();
  submitBtn = findNodes(tree, (n) => n.type === 'button' && n.props?.type === 'submit')[0];
  assert.equal(submitBtn.props.disabled, true);
  assert.ok(extractText(tree).includes('Đang phân tích CV bằng AI...'));

  // Poll returns PARSED -> enables submit and shows green "CV đã sẵn sàng"
  await clock.flushNextTimer();
  pollDeferreds[0].resolve({
    id: 'resume-uploaded-99',
    originalFileName: 'my-new-cv.pdf',
    parsingStatus: 'PARSED',
    parsingErrorMessage: null,
  });
  for (let i = 0; i < 12; i++) await Promise.resolve();

  tree = renderModal();
  submitBtn = findNodes(tree, (n) => n.type === 'button' && n.props?.type === 'submit')[0];
  assert.equal(submitBtn.props.disabled, false);
  assert.ok(extractText(tree).includes('CV đã sẵn sàng'));

  const form = findNodes(tree, (n) => n.type === 'form')[0];
  await form.props.onSubmit({ preventDefault: () => {} });
  assert.deepEqual(appliedPayloads, ['resume-uploaded-99']);

  for (const cleanup of cleanups) cleanup?.();
  assert.equal(clock.pendingCount(), 0);
});

test('ApplyJobModal shows red error state on FAILED and re-enables submit when switching back to existing PARSED CV', async () => {
  const modalSource = readFileSync(
    new URL('../src/components/candidate/ApplyJobModal.tsx', import.meta.url),
    'utf8',
  );
  const compiledModal = ts.transpileModule(modalSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  const clock = createFakeTimers();
  const componentStateModule = { exports: {} };
  runInNewContext(compiledState, {
    module: componentStateModule,
    exports: componentStateModule.exports,
    Date,
    Error,
    setTimeout: clock.timers.setTimeout,
    clearTimeout: clock.timers.clearTimeout,
  });

  const states = [];
  const refs = [];
  const effects = [];
  const pollDeferreds = [];
  const jsx = (type, props) => ({ type, props });

  function findNodes(node, predicate, out = []) {
    if (Array.isArray(node)) {
      for (const child of node) findNodes(child, predicate, out);
      return out;
    }
    if (!node || typeof node !== 'object') return out;
    if (predicate(node)) out.push(node);
    if (node.props?.children !== undefined) {
      findNodes(node.props.children, predicate, out);
    }
    return out;
  }

  function extractText(node) {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(extractText).join(' ');
    if (!node || typeof node !== 'object') return '';
    return extractText(node.props?.children);
  }

  const componentModule = { exports: {} };
  const sandbox = {
    module: componentModule,
    exports: componentModule.exports,
    Date,
    Error,
    setTimeout: clock.timers.setTimeout,
    clearTimeout: clock.timers.clearTimeout,
    require: (name) => {
      if (name === 'react') {
        return {
          default: {},
          useState: (initial) => {
            const idx = stateCursor++;
            if (!(idx in states)) states[idx] = initial;
            return [
              states[idx],
              (val) => {
                states[idx] = typeof val === 'function' ? val(states[idx]) : val;
              },
            ];
          },
          useRef: (initial) => {
            const idx = refCursor++;
            return (refs[idx] ??= { current: initial });
          },
          useEffect: (fn, deps) => {
            effects.push({ fn, deps });
          },
        };
      }
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
      if (name === 'lucide-react') return new Proxy({}, { get: (_t, prop) => String(prop) });
      if (name === 'sonner') return { toast: { success: () => {}, error: () => {}, info: () => {} } };
      if (name === '@/lib/supabase/client') {
        return {
          createClient: () => ({
            auth: { getSession: async () => ({ data: { session: { access_token: 'tok-1' } } }) },
          }),
        };
      }
      if (name === '@/lib/auth-api') {
        return {
          getCurrentProfile: async () => ({
            fullName: 'Nguyen Van A',
            email: 'a@example.com',
            candidateProfile: { primaryResumeId: null },
          }),
        };
      }
      if (name === '@/lib/candidate-api') {
        return {
          getMyResumes: async () => existingParsedResumes,
          uploadResume: async () => ({
            id: 'resume-bad-1',
            originalFileName: 'bad-cv.pdf',
            parsingStatus: 'PENDING',
            createdAt: new Date().toISOString(),
          }),
          getResumeStatus: () => {
            const d = deferred();
            pollDeferreds.push(d);
            return d.promise;
          },
          applyForJob: async () => ({ message: 'OK', applicationId: 'app-1', evaluationStatus: 'QUEUED' }),
        };
      }
      if (name === '@/lib/apply-job-modal-state') return componentStateModule.exports;
      throw new Error(`Unexpected import: ${name}`);
    },
  };

  runInNewContext(compiledModal, sandbox);

  let stateCursor = 0;
  let refCursor = 0;
  const renderModal = () => {
    stateCursor = 0;
    refCursor = 0;
    effects.length = 0;
    return componentModule.exports.ApplyJobModal({
      isOpen: true,
      onClose: () => {},
      jobId: 'job-1',
      jobTitle: 'Backend Engineer',
      companyName: 'SmartRecruit',
      onSuccess: () => {},
    });
  };

  renderModal();
  const cleanups = effects.map((e) => e.fn());
  for (let i = 0; i < 12; i++) await Promise.resolve();

  let tree = renderModal();
  const fileInput = findNodes(tree, (n) => n.type === 'input' && n.props?.type === 'file')[0];
  await fileInput.props.onChange({
    target: { files: [{ name: 'bad-cv.pdf', type: 'application/pdf', size: 1024 }] },
  });

  await clock.flushNextTimer();
  pollDeferreds[0].resolve({
    id: 'resume-bad-1',
    originalFileName: 'bad-cv.pdf',
    parsingStatus: 'FAILED',
    parsingErrorMessage: 'Không đọc được nội dung PDF',
  });
  for (let i = 0; i < 12; i++) await Promise.resolve();

  tree = renderModal();
  let submitBtn = findNodes(tree, (n) => n.type === 'button' && n.props?.type === 'submit')[0];
  assert.equal(submitBtn.props.disabled, true);
  assert.ok(extractText(tree).includes('Không đọc được nội dung PDF'));

  const useExistingBtn = findNodes(
    tree,
    (n) => n.type === 'button' && extractText(n).includes('Dùng CV có sẵn'),
  )[0];
  assert.ok(useExistingBtn);
  useExistingBtn.props.onClick();

  tree = renderModal();
  submitBtn = findNodes(tree, (n) => n.type === 'button' && n.props?.type === 'submit')[0];
  assert.equal(submitBtn.props.disabled, false);

  for (const cleanup of cleanups) cleanup?.();
  assert.equal(clock.pendingCount(), 0);
});

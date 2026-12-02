import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(
  new URL('../src/lib/application-stage.ts', import.meta.url),
  'utf8',
);
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

const moduleBox = { exports: {} };
runInNewContext(compiled, { module: moduleBox, exports: moduleBox.exports });

const { getStageActionKind, getStageActionLabel, getStageActionTitle } =
  moduleBox.exports;

test('the same target stage gets a different action depending on where the application is', () => {
  // "Đang xem xét" used to be the label of every button that led to SCREENING.
  assert.equal(getStageActionKind('RECEIVED', 'SCREENING'), 'primary');
  assert.equal(getStageActionKind('SHORTLISTED', 'SCREENING'), 'back');
  assert.equal(getStageActionKind('OFFERED', 'SCREENING'), 'back');
  assert.equal(getStageActionKind('REJECTED', 'SCREENING'), 'reopen');

  assert.equal(getStageActionLabel('RECEIVED', 'SCREENING'), 'Bắt đầu xem xét');
  assert.equal(
    getStageActionLabel('SHORTLISTED', 'SCREENING'),
    'Đưa về vòng xem xét',
  );
  assert.equal(getStageActionLabel('REJECTED', 'SCREENING'), 'Mở lại hồ sơ');
});

test('rejecting is always "reject", whatever the current stage', () => {
  for (const current of ['RECEIVED', 'SCREENING', 'SHORTLISTED', 'INTERVIEWED']) {
    assert.equal(getStageActionKind(current, 'REJECTED'), 'reject');
    assert.equal(getStageActionLabel(current, 'REJECTED'), 'Từ chối');
  }
});

test('moving a screened application forward is the primary action', () => {
  assert.equal(getStageActionKind('SCREENING', 'SHORTLISTED'), 'primary');
  assert.equal(
    getStageActionLabel('SCREENING', 'SHORTLISTED'),
    'Duyệt qua vòng hồ sơ',
  );
  assert.equal(getStageActionKind('INTERVIEWED', 'OFFERED'), 'primary');
});

test('the confirmation question names the candidate and the real action', () => {
  assert.equal(
    getStageActionTitle('SHORTLISTED', 'REJECTED', 'Đinh Trần Công Chiến'),
    'Từ chối hồ sơ của Đinh Trần Công Chiến?',
  );
  assert.equal(
    getStageActionTitle('REJECTED', 'SCREENING', 'Nguyễn Thu Hằng'),
    'Mở lại hồ sơ của Nguyễn Thu Hằng?',
  );
  assert.equal(
    getStageActionTitle('SCREENING', 'SHORTLISTED', null),
    'Duyệt ứng viên qua vòng hồ sơ?',
  );
});

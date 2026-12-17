import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import ts from 'typescript';

const root = new URL('../src/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(tsx?|jsx?)$/.test(name)) out.push(full);
  }
  return out;
}

const copySource = read('lib/ai-interview-quota-copy.ts');
const copy = {};
new Function('exports', ts.transpileModule(copySource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(copy);

test('thông báo lượt đúng nguyên văn quy tắc trừ khi tạo phòng', () => {
  assert.equal(
    copy.AI_INTERVIEW_QUOTA_NOTICE,
    'Lượt được trừ khi bắt đầu tạo phòng phỏng vấn, kể cả khi chưa qua kiểm tra thiết bị.',
  );
});

test('không còn chữ nào hứa hủy giữa chừng không bị trừ lượt', () => {
  const offenders = walk(root).filter((f) =>
    /Hủy giữa chừng sẽ không bị trừ lượt|không bị trừ lượt/i.test(readFileSync(f, 'utf8')),
  );
  assert.deepEqual(offenders, []);
});

test('hộp thoại tạo phòng hiển thị thông báo và tooltip', () => {
  const src = read('components/candidate/CandidatePremiumActions.tsx');
  assert.match(src, /\{AI_INTERVIEW_QUOTA_NOTICE\}/);
  assert.match(src, /title=\{AI_INTERVIEW_QUOTA_NOTICE\}/);
});

test('trang gói dịch vụ và billing nêu lượt trừ khi tạo phòng', () => {
  for (const rel of ['app/pricing/page.tsx', 'components/candidate/billing/CandidateBillingWorkspace.tsx']) {
    assert.match(read(rel), /AI_INTERVIEW_QUOTA_SHORT/, rel);
  }
  assert.equal(copy.AI_INTERVIEW_QUOTA_SHORT, 'trừ khi tạo phòng');
  assert.match(read('app/admin/packages/page.tsx'), /mỗi lượt trừ khi tạo phòng/);
});

import { requireProfile } from '@/lib/server-profile';
import { VerificationWorkspace } from '@/components/common/contracts/VerificationWorkspace';

export const dynamic = 'force-dynamic';

export default async function CandidateVerificationPage() {
  await requireProfile('CANDIDATE');
  return <VerificationWorkspace />;
}

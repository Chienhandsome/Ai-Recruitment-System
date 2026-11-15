import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const [jobs, candidates, applications, resumes, matches] = await Promise.all([
    prisma.jobPosting.count(),
    prisma.candidateProfile.count(),
    prisma.application.count(),
    prisma.resume.count(),
    prisma.aiMatchingResult.count(),
  ]);

  console.log('--- DATABASE STATS ---');
  console.log(`Jobs (JobPosting): ${jobs}`);
  console.log(`Candidates (CandidateProfile): ${candidates}`);
  console.log(`Applications: ${applications}`);
  console.log(`Resumes: ${resumes}`);
  console.log(`AiMatchingResults: ${matches}`);

  // Fetch sample jobs
  const sampleJobs = await prisma.jobPosting.findMany({
    take: 5,
    select: { id: true, title: true, status: true, employmentType: true, experienceLevel: true },
  });
  console.log('\n--- SAMPLE JOBS ---');
  sampleJobs.forEach((j) => console.log(`- [${j.status}] ${j.title} (${j.experienceLevel}, ${j.employmentType}) - ID: ${j.id}`));

  // Fetch sample applications
  const sampleApps = await prisma.application.findMany({
    take: 5,
    include: {
      candidate: { select: { fullName: true } },
      job: { select: { title: true } },
      aiMatchingResults: { select: { overallScore: true, matchLevel: true, id: true } },
    },
  });
  console.log('\n--- SAMPLE APPLICATIONS ---');
  sampleApps.forEach((a) => {
    const m = a.aiMatchingResults[0];
    const scoreStr = m ? `Score: ${m.overallScore} (${m.matchLevel})` : 'Not matched yet';
    console.log(`- App ${a.id}: Candidate '${a.candidate?.fullName}' -> Job '${a.job?.title}' | ${scoreStr}`);
  });
}

main()
  .catch((e) => console.error(e))
  .finally(async () => {
    await prisma.$disconnect();
  });


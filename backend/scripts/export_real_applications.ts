import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaClient } from '@prisma/client';
import { createEvaluationMessage } from '../src/modules/applications/application-evaluation.snapshot';

const prisma = new PrismaClient();

async function main() {
  console.log('Fetching all applications from database...');
  const applications = await prisma.application.findMany({
    select: {
      id: true,
      profileSnapshot: true,
      candidate: {
        select: {
          id: true,
          fullName: true,
          email: true,
          desiredTitle: true,
        },
      },
      job: {
        select: {
          id: true,
          title: true,
          experienceLevel: true,
          employmentType: true,
        },
      },
      aiMatchingResults: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          id: true,
          overallScore: true,
          matchLevel: true,
          createdAt: true,
        },
      },
    },
  });

  console.log(`Found ${applications.length} applications in database.`);

  const exportedPairs: any[] = [];
  let skipped = 0;

  for (const app of applications) {
    const evalMsg = createEvaluationMessage(app.id, app.profileSnapshot);
    if (!evalMsg) {
      skipped++;
      continue;
    }

    const lastMatch = app.aiMatchingResults[0];
    exportedPairs.push({
      application_id: app.id,
      candidate_name: app.candidate?.fullName ?? 'N/A',
      candidate_id: app.candidate?.id,
      job_title: app.job?.title ?? 'N/A',
      job_id: app.job?.id,
      db_overall_score: lastMatch?.overallScore ? Number(lastMatch.overallScore) : null,
      db_match_level: lastMatch?.matchLevel ?? null,
      db_evaluated_at: lastMatch?.createdAt ?? null,
      evaluation_request: evalMsg,
    });
  }

  const outputDir = path.resolve(__dirname, '../../audit_hcame_v4/datasets');
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }
  const outputPath = path.join(outputDir, 'real_database_applications.json');
  fs.writeFileSync(outputPath, JSON.stringify(exportedPairs, null, 2), 'utf-8');

  console.log(`\n================ EXPORT SUMMARY ================`);
  console.log(`Total Applications in DB : ${applications.length}`);
  console.log(`Valid Evaluation Payloads: ${exportedPairs.length}`);
  console.log(`Skipped (no valid snapshot): ${skipped}`);
  console.log(`Saved to: ${outputPath}`);
}

main()
  .catch((e) => {
    console.error('Export failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

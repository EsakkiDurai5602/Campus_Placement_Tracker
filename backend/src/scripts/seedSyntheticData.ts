import {
  BatchWriteCommand,
  ScanCommand,
  type DynamoDBDocumentClient
} from '@aws-sdk/lib-dynamodb';
import { Keys } from '../repositories/keys.js';
import { BadRequestError } from '../shared/errors.js';
import type {
  Application,
  ApplicationStatus,
  PlacementDrive,
  UserProfile
} from '../types/domain.js';

const COMPANIES = [
  'Acme Robotics',
  'Vertex Cloud',
  'Nimbus FinTech',
  'Pulse Health AI',
  'Orbit Semiconductors',
  'Zenith Logistics',
  'Astra Cyber',
  'Kinetix Mobility',
  'Nova Data Systems',
  'Helios Energy'
];

const DEPARTMENTS = ['CSE', 'ECE', 'IT', 'EEE', 'MECH'];
const STATUSES: ApplicationStatus[] = [
  'APPLIED',
  'UNDER_REVIEW',
  'SHORTLISTED',
  'INTERVIEW_SCHEDULED',
  'SELECTED',
  'OFFERED',
  'REJECTED'
];

export interface SyntheticDataset {
  drives: PlacementDrive[];
  students: UserProfile[];
  applications: Application[];
}

/**
 * Deterministically generates >= 1,000 synthetic drives, students, and applications
 * strictly marked `isSynthetic: true` for pagination, search, filter, and chart testing.
 */
export function buildSyntheticDataset(
  counts: { drivesCount: number; studentsCount: number; applicationsCount: number } = {
    drivesCount: 50,
    studentsCount: 100,
    applicationsCount: 950
  }
): SyntheticDataset {
  const baseDate = new Date('2026-11-10T09:00:00.000Z').getTime();

  const drives: PlacementDrive[] = [];
  for (let i = 0; i < counts.drivesCount; i++) {
    const company = `${COMPANIES[i % COMPANIES.length]} ${Math.floor(i / COMPANIES.length) + 1}`;
    const createdAt = new Date(baseDate + (i % 25) * 86400000).toISOString();
    const closeAt = new Date(Date.parse('2026-12-30T23:59:59.000Z') + i * 3600000).toISOString();
    drives.push({
      driveId: `syn-drv-${String(i + 1).padStart(4, '0')}`,
      companyName: company,
      companyNameLower: company.toLowerCase(),
      roleTitle: i % 2 === 0 ? 'Software Engineer' : 'Data Analyst',
      description: `Synthetic campus placement drive #${i + 1} for PlaceTrack assessment.`,
      eligibility: {
        minCgpa: 6.5 + (i % 4) * 0.5,
        allowedDepartments: [DEPARTMENTS[i % DEPARTMENTS.length]!, DEPARTMENTS[(i + 1) % DEPARTMENTS.length]!],
        graduationYear: 2027
      },
      packageRangeLpa: { min: 6 + (i % 6), max: 12 + (i % 8) },
      locations: [i % 2 === 0 ? 'Bengaluru' : 'Hyderabad'],
      requiredDocuments: ['RESUME'],
      assignedRecruiterIds: [`syn-rec-${(i % 5) + 1}`],
      openAt: '2026-11-01T00:00:00.000Z',
      closeAt,
      status: i % 10 === 9 ? 'CLOSED' : 'PUBLISHED',
      createdBy: 'syn-tpo-1',
      createdAt,
      updatedAt: createdAt,
      isSynthetic: true
    });
  }

  const students: UserProfile[] = [];
  for (let i = 0; i < counts.studentsCount; i++) {
    const createdAt = new Date(baseDate + (i % 15) * 86400000).toISOString();
    students.push({
      userId: `syn-stu-${String(i + 1).padStart(4, '0')}`,
      email: `synthetic.student.${i + 1}@example.invalid`,
      fullName: `Synthetic Student ${i + 1}`,
      role: 'STUDENT',
      status: 'ACTIVE',
      department: DEPARTMENTS[i % DEPARTMENTS.length]!,
      cgpa: Number((6.5 + (i % 35) * 0.1).toFixed(2)),
      graduationYear: 2027,
      isSynthetic: true,
      createdAt,
      updatedAt: createdAt
    });
  }

  const applications: Application[] = [];
  for (let i = 0; i < counts.applicationsCount; i++) {
    const student = students[i % students.length]!;
    const drive = drives[Math.floor(i / students.length) % drives.length]!;
    const createdAt = new Date(baseDate + (i % 25) * 86400000 + (i % 60) * 60000).toISOString();
    applications.push({
      applicationId: `syn-app-${String(i + 1).padStart(5, '0')}`,
      driveId: drive.driveId,
      studentId: student.userId,
      studentEmail: student.email,
      studentName: student.fullName,
      studentDepartment: student.department,
      studentCgpa: student.cgpa,
      status: STATUSES[i % STATUSES.length]!,
      createdAt,
      updatedAt: createdAt,
      isSynthetic: true
    });
  }

  return { drives, students, applications };
}

async function batchPutAll(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  items: Record<string, unknown>[]
): Promise<number> {
  let written = 0;
  for (let i = 0; i < items.length; i += 25) {
    const chunk = items.slice(i, i + 25);
    await docClient.send(
      new BatchWriteCommand({
        RequestItems: {
          [tableName]: chunk.map((Item) => ({ PutRequest: { Item } }))
        }
      })
    );
    written += chunk.length;
  }
  return written;
}

export async function seedSyntheticData(options: {
  docClient: DynamoDBDocumentClient;
  tableName: string;
  environment: string;
  confirm: boolean;
  counts?: { drivesCount: number; studentsCount: number; applicationsCount: number };
}): Promise<{ totalItemsWritten: number }> {
  if (options.environment === 'prod') {
    throw new BadRequestError('Refusing to seed synthetic records into production.');
  }
  if (!options.confirm) {
    throw new BadRequestError('Explicit confirmation is required before seeding.');
  }

  const dataset = buildSyntheticDataset(options.counts);
  const items: Record<string, unknown>[] = [];

  for (const d of dataset.drives) {
    items.push({
      ...Keys.driveMeta(d.driveId),
      ...Keys.driveStatusGsi1(d.status, d.closeAt, d.driveId),
      entityRecordType: 'PLACEMENT_DRIVE',
      ...d
    });
  }
  for (const s of dataset.students) {
    items.push({
      ...Keys.userProfile(s.userId),
      ...Keys.userEmailGsi1(s.email, s.userId),
      ...Keys.userRoleGsi2(s.role, s.userId),
      entityRecordType: 'USER_PROFILE',
      ...s
    });
  }
  for (const a of dataset.applications) {
    items.push({
      ...Keys.applicationMeta(a.applicationId),
      ...Keys.applicationStatusGsi2(a.status, a.updatedAt, a.applicationId),
      entityRecordType: 'APPLICATION',
      ...a
    });
    items.push({
      ...Keys.driveApplication(a.driveId, a.applicationId),
      entityRecordType: 'DRIVE_APPLICATION_INDEX',
      ...a
    });
    items.push({
      ...Keys.studentApplication(a.studentId, a.createdAt, a.applicationId),
      entityRecordType: 'STUDENT_APPLICATION_INDEX',
      ...a
    });
  }

  // Materialize summary & daily counters so dashboard charts populate immediately without table scans
  const summaryCounts: Record<string, number> = {
    totalDrives: dataset.drives.length,
    publishedDrives: dataset.drives.filter((d) => d.status === 'PUBLISHED').length
  };
  for (const st of STATUSES) summaryCounts[st] = 0;
  const dailyMap = new Map<string, { drivesCreated: number; applicationsSubmitted: number }>();

  for (const d of dataset.drives) {
    const day = d.createdAt.slice(0, 10);
    const entry = dailyMap.get(day) ?? { drivesCreated: 0, applicationsSubmitted: 0 };
    entry.drivesCreated += 1;
    dailyMap.set(day, entry);
  }
  for (const a of dataset.applications) {
    summaryCounts[a.status] = (summaryCounts[a.status] ?? 0) + 1;
    const day = a.createdAt.slice(0, 10);
    const entry = dailyMap.get(day) ?? { drivesCreated: 0, applicationsSubmitted: 0 };
    entry.applicationsSubmitted += 1;
    dailyMap.set(day, entry);
  }

  items.push({
    ...Keys.dashboardSummary(),
    entityRecordType: 'DASHBOARD_SUMMARY',
    isSynthetic: true,
    ...summaryCounts
  });
  for (const [day, counts] of dailyMap.entries()) {
    items.push({
      ...Keys.dashboardDaily(day),
      entityRecordType: 'DASHBOARD_DAILY',
      isSynthetic: true,
      ...counts
    });
  }

  const totalItemsWritten = await batchPutAll(options.docClient, options.tableName, items);
  return { totalItemsWritten };
}

/**
 * Controlled maintenance cleanup restricted strictly to `isSynthetic === true` items.
 */
export async function cleanupSyntheticData(options: {
  docClient: DynamoDBDocumentClient;
  tableName: string;
  environment: string;
  confirm: boolean;
}): Promise<{ deletedCount: number }> {
  if (options.environment === 'prod') {
    throw new BadRequestError('Refusing to run synthetic cleanup against production.');
  }
  if (!options.confirm) {
    throw new BadRequestError('Explicit confirmation is required before cleanup.');
  }

  const scanRes = await options.docClient.send(
    new ScanCommand({
      TableName: options.tableName,
      FilterExpression: 'isSynthetic = :true',
      ExpressionAttributeValues: { ':true': true },
      ProjectionExpression: 'PK, SK, isSynthetic'
    })
  );

  const targets = (scanRes.Items ?? []).filter((item) => item.isSynthetic === true);
  let deletedCount = 0;
  for (let i = 0; i < targets.length; i += 25) {
    const chunk = targets.slice(i, i + 25);
    await options.docClient.send(
      new BatchWriteCommand({
        RequestItems: {
          [options.tableName]: chunk.map((item) => ({
            DeleteRequest: { Key: { PK: item.PK, SK: item.SK } }
          }))
        }
      })
    );
    deletedCount += chunk.length;
  }
  return { deletedCount };
}

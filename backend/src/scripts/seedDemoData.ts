import { randomUUID } from 'node:crypto';
import {
  AdminAddUserToGroupCommand,
  AdminConfirmSignUpCommand,
  AdminSetUserPasswordCommand,
  AdminUpdateUserAttributesCommand,
  ListUsersCommand,
  SignUpCommand,
  type CognitoIdentityProviderClient
} from '@aws-sdk/client-cognito-identity-provider';
import {
  GetCommand,
  PutCommand,
  ScanCommand,
  TransactWriteCommand,
  UpdateCommand,
  type DynamoDBDocumentClient
} from '@aws-sdk/lib-dynamodb';
import { Keys } from '../repositories/keys.js';
import { BadRequestError } from '../shared/errors.js';
import type {
  Application,
  ApplicationStatus,
  ChatMessage,
  PlacementDrive,
  Role,
  UserProfile
} from '../types/domain.js';

export const DEMO_TPO_EMAIL = 'trainingandplacement543@gmail.com';

export interface DemoRecruiterSpec {
  email: string;
  fullName: string;
  companyName: string;
}

export interface DemoStudentSpec {
  email: string;
  fullName: string;
  department: string;
  cgpa: number;
  graduationYear: number;
}

export const DEMO_RECRUITERS: DemoRecruiterSpec[] = [
  {
    email: 'esakkidurai5600+recruiter1@gmail.com',
    fullName: 'Priya Nair',
    companyName: 'Acme Cloud Systems'
  },
  {
    email: 'esakkidurai5600+recruiter2@gmail.com',
    fullName: 'Arjun Mehta',
    companyName: 'Vertex Robotics'
  },
  {
    email: 'esakkidurai5600+recruiter3@gmail.com',
    fullName: 'Kavya Rao',
    companyName: 'Nimbus FinTech'
  },
  {
    email: 'esakkidurai5600+recruiter4@gmail.com',
    fullName: 'Rohan Verma',
    companyName: 'Helios AI'
  }
];

const DEMO_DEPARTMENTS = ['CSE', 'ECE', 'IT', 'EEE', 'CSE', 'ECE', 'IT', 'CSE', 'EEE', 'CSE'];
const DEMO_NAMES = [
  'Aarav Sharma',
  'Divya Krishnan',
  'Karthik Subramanian',
  'Meera Iyer',
  'Nikhil Patel',
  'Pooja Deshmukh',
  'Rahul Menon',
  'Sneha Kulkarni',
  'Vikram Reddy',
  'Ananya Joshi'
];

export const DEMO_STUDENTS: DemoStudentSpec[] = Array.from({ length: 10 }, (_, idx) => ({
  email: `esakkidurai5600+student${idx + 1}@gmail.com`,
  fullName: DEMO_NAMES[idx] ?? `Student ${idx + 1}`,
  department: DEMO_DEPARTMENTS[idx % DEMO_DEPARTMENTS.length]!,
  cgpa: Number((7.5 + idx * 0.18).toFixed(2)),
  graduationYear: 2027
}));

interface DemoDriveTemplate {
  driveId: string;
  recruiterIndex: number;
  companyName: string;
  roleTitle: string;
  description: string;
  minCgpa: number;
  allowedDepartments: string[];
  packageRangeLpa: { min: number; max: number };
  locations: string[];
}

const DEMO_DRIVE_TEMPLATES: DemoDriveTemplate[] = [
  {
    driveId: 'demo-drv-acme-backend',
    recruiterIndex: 0,
    companyName: 'Acme Cloud Systems',
    roleTitle: 'Cloud Backend Engineer',
    description: 'Build serverless Node.js, AWS Lambda, and DynamoDB APIs at scale.',
    minCgpa: 7.0,
    allowedDepartments: ['CSE', 'IT', 'ECE'],
    packageRangeLpa: { min: 12, max: 16 },
    locations: ['Bengaluru', 'Hyderabad']
  },
  {
    driveId: 'demo-drv-vertex-embedded',
    recruiterIndex: 1,
    companyName: 'Vertex Robotics',
    roleTitle: 'Robotics Software Engineer',
    description: 'Real-time autonomous navigation, telemetry, and embedded control pipelines.',
    minCgpa: 7.2,
    allowedDepartments: ['CSE', 'ECE', 'EEE'],
    packageRangeLpa: { min: 11, max: 15 },
    locations: ['Bengaluru', 'Pune']
  },
  {
    driveId: 'demo-drv-nimbus-fullstack',
    recruiterIndex: 2,
    companyName: 'Nimbus FinTech',
    roleTitle: 'Full-Stack SDE-1',
    description: 'High-reliability payment workflows using Next.js, TypeScript, and event-driven APIs.',
    minCgpa: 7.0,
    allowedDepartments: ['CSE', 'IT', 'ECE', 'EEE'],
    packageRangeLpa: { min: 10, max: 14 },
    locations: ['Chennai', 'Bengaluru']
  },
  {
    driveId: 'demo-drv-helios-ml',
    recruiterIndex: 3,
    companyName: 'Helios AI',
    roleTitle: 'Applied AI Engineer',
    description: 'Develop evaluation pipelines, retrieval workflows, and inference microservices.',
    minCgpa: 7.5,
    allowedDepartments: ['CSE', 'IT'],
    packageRangeLpa: { min: 14, max: 19 },
    locations: ['Hyderabad', 'Remote']
  },
  {
    driveId: 'demo-drv-acme-sre',
    recruiterIndex: 0,
    companyName: 'Acme Cloud Systems',
    roleTitle: 'Site Reliability Intern -> FTE',
    description: 'Cloud observability, AWS CloudFormation automation, and chaos testing.',
    minCgpa: 6.8,
    allowedDepartments: ['CSE', 'IT', 'ECE', 'EEE'],
    packageRangeLpa: { min: 9, max: 12 },
    locations: ['Bengaluru']
  },
  {
    driveId: 'demo-drv-nimbus-qa',
    recruiterIndex: 2,
    companyName: 'Nimbus FinTech',
    roleTitle: 'SDET & Automation Engineer',
    description: 'End-to-end API contract, Playwright, and security verification engineering.',
    minCgpa: 6.5,
    allowedDepartments: ['CSE', 'IT', 'ECE', 'EEE'],
    packageRangeLpa: { min: 8, max: 11 },
    locations: ['Chennai']
  }
];

const DEMO_RECRUITER_OVERRIDES: Record<string, number> = {
  techex: 0,
  techix: 0
};

export function selectDemoRecruiterForDrive(
  companyName: string,
  recruiters: readonly UserProfile[],
  fallbackIndex: number
): UserProfile {
  if (recruiters.length === 0) {
    throw new Error('At least one demo recruiter is required to assign a drive.');
  }

  const companyKey = companyName.trim().toLowerCase();
  const overrideIndex = DEMO_RECRUITER_OVERRIDES[companyKey];
  if (overrideIndex !== undefined) {
    const recruiter = recruiters[overrideIndex];
    if (recruiter) return recruiter;
  }

  return (
    recruiters.find(
      (recruiter) =>
        recruiter.companyName &&
        companyKey.includes(recruiter.companyName.split(' ')[0]!.toLowerCase())
    ) ?? recruiters[fallbackIndex % recruiters.length]!
  );
}

async function findCognitoSubByEmail(
  cognito: CognitoIdentityProviderClient,
  userPoolId: string,
  email: string
): Promise<string | null> {
  const escaped = email.toLowerCase().replace(/"/g, '\\"');
  const res = await cognito.send(
    new ListUsersCommand({
      UserPoolId: userPoolId,
      Filter: `email = "${escaped}"`,
      Limit: 2
    })
  );
  const matched = res.Users?.[0];
  const sub = matched?.Attributes?.find((a) => a.Name === 'sub')?.Value ?? matched?.Username;
  return sub ?? null;
}

async function ensureCognitoUser(options: {
  cognito: CognitoIdentityProviderClient;
  userPoolId: string;
  clientId: string;
  email: string;
  fullName: string;
  role: Role;
  password: string;
}): Promise<string> {
  const normalized = options.email.toLowerCase();
  let sub = await findCognitoSubByEmail(options.cognito, options.userPoolId, normalized);

  if (!sub) {
    const res = await options.cognito.send(
      new SignUpCommand({
        ClientId: options.clientId,
        Username: normalized,
        Password: options.password,
        UserAttributes: [
          { Name: 'email', Value: normalized },
          { Name: 'name', Value: options.fullName }
        ]
      })
    );
    if (!res.UserSub) {
      throw new Error(`Cognito failed to return sub for ${normalized}`);
    }
    sub = res.UserSub;

    if (!res.UserConfirmed) {
      await options.cognito.send(
        new AdminConfirmSignUpCommand({
          UserPoolId: options.userPoolId,
          Username: normalized
        })
      );
    }
  } else {
    try {
      await options.cognito.send(
        new AdminConfirmSignUpCommand({
          UserPoolId: options.userPoolId,
          Username: normalized
        })
      );
    } catch (err) {
      const name = (err as { name?: string } | undefined)?.name;
      const message = (err as { message?: string } | undefined)?.message ?? '';
      if (name !== 'NotAuthorizedException' || !/already confirmed/i.test(message)) {
        throw err;
      }
    }
  }

  await options.cognito.send(
    new AdminUpdateUserAttributesCommand({
      UserPoolId: options.userPoolId,
      Username: normalized,
      UserAttributes: [
        { Name: 'email_verified', Value: 'true' },
        { Name: 'name', Value: options.fullName }
      ]
    })
  );

  await options.cognito.send(
    new AdminSetUserPasswordCommand({
      UserPoolId: options.userPoolId,
      Username: normalized,
      Password: options.password,
      Permanent: true
    })
  );

  await options.cognito.send(
    new AdminAddUserToGroupCommand({
      UserPoolId: options.userPoolId,
      Username: normalized,
      GroupName: options.role
    })
  );

  return sub;
}

async function upsertDynamoProfile(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  profile: UserProfile
): Promise<void> {
  await docClient.send(
    new PutCommand({
      TableName: tableName,
      Item: {
        ...Keys.userProfile(profile.userId),
        ...Keys.userEmailGsi1(profile.email, profile.userId),
        ...Keys.userRoleGsi2(profile.role, profile.userId),
        entityRecordType: 'USER_PROFILE',
        ...profile
      }
    })
  );
}

export async function seedDemoDataset(options: {
  docClient: DynamoDBDocumentClient;
  cognito: CognitoIdentityProviderClient;
  tableName: string;
  userPoolId: string;
  clientId: string;
  password: string;
  tpoPassword?: string | undefined;
  confirm: boolean;
}): Promise<{
  tpoUserId: string | null;
  recruitersSeeded: number;
  studentsSeeded: number;
  drivesAssigned: number;
  drivesCreated: number;
  applicationsCreated: number;
  chatMessagesCreated: number;
}> {
  if (!options.confirm) {
    throw new BadRequestError('Pass --confirm to run demo seeding.');
  }
  if (options.password.length < 8) {
    throw new BadRequestError('Demo password must be at least 8 characters.');
  }

  const now = new Date().toISOString();

  // 1. Reuse the configured TPO, creating it only when the pool has no matching user.
  let tpoUserId = await findCognitoSubByEmail(options.cognito, options.userPoolId, DEMO_TPO_EMAIL);
  if (!tpoUserId) {
    tpoUserId = await ensureCognitoUser({
      cognito: options.cognito,
      userPoolId: options.userPoolId,
      clientId: options.clientId,
      email: DEMO_TPO_EMAIL,
      fullName: 'Training and Placement Officer',
      role: 'TPO',
      password: options.password
    });

    await upsertDynamoProfile(options.docClient, options.tableName, {
      userId: tpoUserId,
      email: DEMO_TPO_EMAIL,
      fullName: 'Training and Placement Officer',
      role: 'TPO',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now
    });
  } else {
    await options.cognito.send(
      new AdminAddUserToGroupCommand({
        UserPoolId: options.userPoolId,
        Username: DEMO_TPO_EMAIL,
        GroupName: 'TPO'
      })
    );

    if (options.tpoPassword) {
      await options.cognito.send(
        new AdminSetUserPasswordCommand({
          UserPoolId: options.userPoolId,
          Username: DEMO_TPO_EMAIL,
          Password: options.tpoPassword,
          Permanent: true
        })
      );
    }

    const tpoProfile = await options.docClient.send(
      new GetCommand({
        TableName: options.tableName,
        Key: Keys.userProfile(tpoUserId)
      })
    );
    if (!tpoProfile.Item) {
      await upsertDynamoProfile(options.docClient, options.tableName, {
        userId: tpoUserId,
        email: DEMO_TPO_EMAIL,
        fullName: 'Training and Placement Officer',
        role: 'TPO',
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now
      });
    }
  }

  // 2. Ensure 4 demo Recruiters exist in Cognito + DynamoDB
  const seededRecruiters: UserProfile[] = [];
  for (const spec of DEMO_RECRUITERS) {
    const userId = await ensureCognitoUser({
      cognito: options.cognito,
      userPoolId: options.userPoolId,
      clientId: options.clientId,
      email: spec.email,
      fullName: spec.fullName,
      role: 'RECRUITER',
      password: options.password
    });
    const profile: UserProfile = {
      userId,
      email: spec.email.toLowerCase(),
      fullName: spec.fullName,
      role: 'RECRUITER',
      status: 'ACTIVE',
      companyName: spec.companyName,
      createdAt: now,
      updatedAt: now
    };
    await upsertDynamoProfile(options.docClient, options.tableName, profile);
    seededRecruiters.push(profile);
  }

  // 3. Ensure 10 demo Students exist in Cognito + DynamoDB
  const seededStudents: UserProfile[] = [];
  for (const spec of DEMO_STUDENTS) {
    const userId = await ensureCognitoUser({
      cognito: options.cognito,
      userPoolId: options.userPoolId,
      clientId: options.clientId,
      email: spec.email,
      fullName: spec.fullName,
      role: 'STUDENT',
      password: options.password
    });
    const profile: UserProfile = {
      userId,
      email: spec.email.toLowerCase(),
      fullName: spec.fullName,
      role: 'STUDENT',
      status: 'ACTIVE',
      department: spec.department,
      cgpa: spec.cgpa,
      graduationYear: spec.graduationYear,
      createdAt: now,
      updatedAt: now
    };
    await upsertDynamoProfile(options.docClient, options.tableName, profile);
    seededStudents.push(profile);
  }

  // 4. Ensure 6 realistic published drives exist and are assigned to respective recruiters
  let drivesCreated = 0;
  const openAt = new Date(Date.now() - 86400_000).toISOString();
  const closeAt = new Date(Date.now() + 90 * 86400_000).toISOString();

  for (const tpl of DEMO_DRIVE_TEMPLATES) {
    const rec = seededRecruiters[tpl.recruiterIndex]!;
    const existing = await options.docClient.send(
      new GetCommand({
        TableName: options.tableName,
        Key: Keys.driveMeta(tpl.driveId)
      })
    );

    if (!existing.Item) {
      const drive: PlacementDrive = {
        driveId: tpl.driveId,
        companyName: tpl.companyName,
        companyNameLower: tpl.companyName.toLowerCase(),
        roleTitle: tpl.roleTitle,
        description: tpl.description,
        eligibility: {
          minCgpa: tpl.minCgpa,
          allowedDepartments: tpl.allowedDepartments,
          graduationYear: 2027
        },
        packageRangeLpa: tpl.packageRangeLpa,
        locations: tpl.locations,
        requiredDocuments: ['RESUME'],
        assignedRecruiterIds: [rec.userId],
        openAt,
        closeAt,
        status: 'PUBLISHED',
        createdBy: tpoUserId,
        createdAt: now,
        updatedAt: now
      };
      await options.docClient.send(
        new PutCommand({
          TableName: options.tableName,
          Item: {
            ...Keys.driveMeta(drive.driveId),
            ...Keys.driveStatusGsi1('PUBLISHED', closeAt, drive.driveId),
            entityRecordType: 'PLACEMENT_DRIVE',
            ...drive
          }
        })
      );
      drivesCreated += 1;
    }
  }

  // 5. Assign ALL non-synthetic drives in the table to their respective recruiter
  let drivesAssigned = 0;
  let lastKey: Record<string, unknown> | undefined;
  const activeDrives: PlacementDrive[] = [];
  const recruiterByDriveId = new Map<string, UserProfile>();

  do {
    const scanRes = await options.docClient.send(
      new ScanCommand({
        TableName: options.tableName,
        FilterExpression:
          'begins_with(PK, :drvPrefix) AND SK = :meta AND attribute_not_exists(isSynthetic)',
        ExpressionAttributeValues: {
          ':drvPrefix': 'DRIVE#',
          ':meta': 'META'
        },
        ...(lastKey ? { ExclusiveStartKey: lastKey } : {})
      })
    );

    for (const rawItem of scanRes.Items ?? []) {
      const drive = rawItem as PlacementDrive;
      activeDrives.push(drive);

      const matchedRec = selectDemoRecruiterForDrive(
        drive.companyName,
        seededRecruiters,
        drivesAssigned
      );
      recruiterByDriveId.set(drive.driveId, matchedRec);

      const existingIds = Array.isArray(drive.assignedRecruiterIds) ? drive.assignedRecruiterIds : [];
      const nextRecruiters = Array.from(new Set([...existingIds, matchedRec.userId]));

      if (nextRecruiters.length !== existingIds.length || !existingIds.includes(matchedRec.userId)) {
        await options.docClient.send(
          new UpdateCommand({
            TableName: options.tableName,
            Key: Keys.driveMeta(drive.driveId),
            UpdateExpression: 'SET assignedRecruiterIds = :ids, updatedAt = :updatedAt',
            ExpressionAttributeValues: {
              ':ids': nextRecruiters,
              ':updatedAt': now
            }
          })
        );
        drive.assignedRecruiterIds = nextRecruiters;
      }

      for (const recruiterId of nextRecruiters) {
        await options.docClient.send(
          new PutCommand({
            TableName: options.tableName,
            Item: {
              ...Keys.recruiterDrive(drive.driveId, recruiterId),
              entityRecordType: 'RECRUITER_DRIVE_ASSIGNMENT',
              driveId: drive.driveId,
              recruiterId,
              createdAt: now
            }
          })
        );
      }
      drivesAssigned += 1;
    }

    lastKey = scanRes.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (lastKey);

  // 6. Seed applications from the 10 students across published drives + starter chat messages
  let applicationsCreated = 0;
  let chatMessagesCreated = 0;
  const publishedDrives = activeDrives.filter((d) => d.status === 'PUBLISHED');
  const demoStatuses: ApplicationStatus[] = [
    'SHORTLISTED',
    'INTERVIEW_SCHEDULED',
    'APPLIED',
    'UNDER_REVIEW',
    'OFFERED'
  ];

  for (let sIdx = 0; sIdx < seededStudents.length; sIdx++) {
    const student = seededStudents[sIdx]!;
    // Apply each seeded student to 2 published drives they match
    const candidateDrives = publishedDrives.slice(0, 6);
    let appliedForStudent = 0;

    for (let dOffset = 0; dOffset < candidateDrives.length && appliedForStudent < 2; dOffset++) {
      const drive = candidateDrives[(sIdx + dOffset) % candidateDrives.length]!;
      if ((student.cgpa ?? 0) < drive.eligibility.minCgpa) continue;
      if (
        drive.eligibility.allowedDepartments.length > 0 &&
        (!student.department || !drive.eligibility.allowedDepartments.includes(student.department))
      ) {
        continue;
      }

      const lockCheck = await options.docClient.send(
        new GetCommand({
          TableName: options.tableName,
          Key: Keys.applicationLock(drive.driveId, student.userId)
        })
      );
      if (lockCheck.Item) {
        appliedForStudent += 1;
        continue;
      }

      const applicationId = randomUUID();
      const status = demoStatuses[(sIdx + dOffset) % demoStatuses.length]!;
      const app: Application = {
        applicationId,
        driveId: drive.driveId,
        studentId: student.userId,
        studentEmail: student.email,
        studentName: student.fullName,
        ...(student.department ? { studentDepartment: student.department } : {}),
        ...(student.cgpa !== undefined ? { studentCgpa: student.cgpa } : {}),
        coverNote: `Excited to apply for ${drive.roleTitle} at ${drive.companyName}.`,
        status,
        createdAt: now,
        updatedAt: now
      };

      await options.docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: options.tableName,
                Item: {
                  ...Keys.applicationLock(drive.driveId, student.userId),
                  entityRecordType: 'APPLICATION_LOCK',
                  applicationId,
                  createdAt: now
                },
                ConditionExpression: 'attribute_not_exists(PK)'
              }
            },
            {
              Put: {
                TableName: options.tableName,
                Item: {
                  ...Keys.applicationMeta(applicationId),
                  ...Keys.applicationStatusGsi2(status, now, applicationId),
                  entityRecordType: 'APPLICATION',
                  ...app
                },
                ConditionExpression: 'attribute_not_exists(PK)'
              }
            },
            {
              Put: {
                TableName: options.tableName,
                Item: {
                  ...Keys.driveApplication(drive.driveId, applicationId),
                  entityRecordType: 'DRIVE_APPLICATION_INDEX',
                  ...app
                }
              }
            },
            {
              Put: {
                TableName: options.tableName,
                Item: {
                  ...Keys.studentApplication(student.userId, now, applicationId),
                  entityRecordType: 'STUDENT_APPLICATION_INDEX',
                  ...app
                }
              }
            }
          ]
        })
      );
      applicationsCreated += 1;
      appliedForStudent += 1;

      // Seed starter recruiter <-> student conversation for first few applications
      const recProfile = recruiterByDriveId.get(drive.driveId);
      if (chatMessagesCreated < 8 && recProfile) {
        const msgId = randomUUID();
        const chatItem: ChatMessage = {
          messageId: msgId,
          applicationId,
          driveId: drive.driveId,
          senderUserId: recProfile.userId,
          senderName: recProfile.fullName,
          senderRole: 'RECRUITER',
          body: `Hi ${student.fullName}, thanks for applying to ${drive.companyName} (${drive.roleTitle})! Feel free to message here with any questions before your next round.`,
          createdAt: now
        };
        await options.docClient.send(
          new PutCommand({
            TableName: options.tableName,
            Item: {
              ...Keys.chatMessage(applicationId, now, msgId),
              entityRecordType: 'CHAT_MESSAGE',
              ...chatItem
            }
          })
        );
        chatMessagesCreated += 1;
      }
    }
  }

  return {
    tpoUserId,
    recruitersSeeded: seededRecruiters.length,
    studentsSeeded: seededStudents.length,
    drivesAssigned,
    drivesCreated,
    applicationsCreated,
    chatMessagesCreated
  };
}

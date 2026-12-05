import {
  GetCommand,
  QueryCommand,
  UpdateCommand,
  type DynamoDBDocumentClient
} from '@aws-sdk/lib-dynamodb';
import type { ApplicationStatus, DailyMetric, DashboardSummary } from '../types/domain.js';
import { Keys } from './keys.js';

const ALL_STATUSES: ApplicationStatus[] = [
  'APPLIED',
  'UNDER_REVIEW',
  'SHORTLISTED',
  'INTERVIEW_SCHEDULED',
  'SELECTED',
  'OFFERED',
  'REJECTED',
  'WITHDRAWN'
];

export class DashboardRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  async incrementDriveCounters(dateYmd: string, publishedDelta = 0): Promise<void> {
    await Promise.all([
      this.docClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: Keys.dashboardSummary(),
          UpdateExpression: 'ADD totalDrives :one, publishedDrives :pub',
          ExpressionAttributeValues: { ':one': 1, ':pub': publishedDelta }
        })
      ),
      this.docClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: Keys.dashboardDaily(dateYmd),
          UpdateExpression: 'ADD drivesCreated :one',
          ExpressionAttributeValues: { ':one': 1 }
        })
      )
    ]);
  }

  async incrementPublishedDrives(delta: number): Promise<void> {
    await this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: Keys.dashboardSummary(),
        UpdateExpression: 'ADD publishedDrives :delta',
        ExpressionAttributeValues: { ':delta': delta }
      })
    );
  }

  async incrementApplicationCreated(dateYmd: string): Promise<void> {
    await Promise.all([
      this.docClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: Keys.dashboardSummary(),
          UpdateExpression: 'ADD #applied :one',
          ExpressionAttributeNames: { '#applied': 'APPLIED' },
          ExpressionAttributeValues: { ':one': 1 }
        })
      ),
      this.docClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: Keys.dashboardDaily(dateYmd),
          UpdateExpression: 'ADD applicationsSubmitted :one',
          ExpressionAttributeValues: { ':one': 1 }
        })
      )
    ]);
  }

  async recordStatusTransition(from: ApplicationStatus, to: ApplicationStatus): Promise<void> {
    if (from === to) return;
    await this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: Keys.dashboardSummary(),
        UpdateExpression: 'ADD #from :negOne, #to :one',
        ExpressionAttributeNames: { '#from': from, '#to': to },
        ExpressionAttributeValues: { ':negOne': -1, ':one': 1 }
      })
    );
  }

  async getSummary(): Promise<DashboardSummary> {
    const res = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: Keys.dashboardSummary()
      })
    );
    const item = res.Item ?? {};
    const statusCounts = {} as Record<ApplicationStatus, number>;
    for (const status of ALL_STATUSES) {
      statusCounts[status] = typeof item[status] === 'number' ? Math.max(0, item[status]) : 0;
    }
    return {
      totalDrives: typeof item.totalDrives === 'number' ? Math.max(0, item.totalDrives) : 0,
      publishedDrives:
        typeof item.publishedDrives === 'number' ? Math.max(0, item.publishedDrives) : 0,
      statusCounts
    };
  }

  async getDailyMetrics(fromDate: string, toDate: string): Promise<DailyMetric[]> {
    const res = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'PK = :pk AND SK BETWEEN :from AND :to',
        ExpressionAttributeValues: {
          ':pk': 'STATS#DAILY',
          ':from': fromDate,
          ':to': toDate
        }
      })
    );
    return (res.Items ?? []).map((item) => ({
      date: String(item.SK),
      drivesCreated: typeof item.drivesCreated === 'number' ? item.drivesCreated : 0,
      applicationsSubmitted:
        typeof item.applicationsSubmitted === 'number' ? item.applicationsSubmitted : 0
    }));
  }
}

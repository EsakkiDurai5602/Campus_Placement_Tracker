import type { ApplicationStatus, DriveStatus, Role } from '../types/domain.js';

/**
 * Single-table key builders for PlaceTrack DynamoDB items.
 */
export const Keys = {
  userProfile: (userId: string) => ({
    PK: `USER#${userId}`,
    SK: 'PROFILE'
  }),
  userRole: (userId: string, role: Role) => ({
    PK: `USER#${userId}`,
    SK: `ROLE#${role}`
  }),
  userEmailGsi1: (email: string, userId: string) => ({
    GSI1PK: `EMAIL#${email.toLowerCase()}`,
    GSI1SK: `USER#${userId}`
  }),
  userRoleGsi2: (role: Role, userId: string) => ({
    GSI2PK: `ROLE#${role}`,
    GSI2SK: `USER#${userId}`
  }),
  driveMeta: (driveId: string) => ({
    PK: `DRIVE#${driveId}`,
    SK: 'META'
  }),
  driveStatusGsi1: (status: DriveStatus, closeAt: string, driveId: string) => ({
    GSI1PK: `DRIVES#${status}`,
    GSI1SK: `${closeAt}#${driveId}`
  }),
  recruiterDrive: (driveId: string, recruiterId: string) => ({
    PK: `DRIVE#${driveId}`,
    SK: `RECRUITER#${recruiterId}`,
    GSI2PK: `RECRUITER#${recruiterId}`,
    GSI2SK: `DRIVE#${driveId}`
  }),
  applicationMeta: (applicationId: string) => ({
    PK: `APPLICATION#${applicationId}`,
    SK: 'META'
  }),
  driveApplication: (driveId: string, applicationId: string) => ({
    PK: `DRIVE#${driveId}`,
    SK: `APPLICATION#${applicationId}`
  }),
  studentApplication: (studentId: string, createdAt: string, applicationId: string) => ({
    PK: `USER#${studentId}`,
    SK: `APPLICATION#${createdAt}#${applicationId}`
  }),
  applicationStatusGsi2: (status: ApplicationStatus, updatedAt: string, applicationId: string) => ({
    GSI2PK: `APPSTATUS#${status}`,
    GSI2SK: `${updatedAt}#${applicationId}`
  }),
  applicationLock: (driveId: string, studentId: string) => ({
    PK: `LOCK#DRIVE#${driveId}#STUDENT#${studentId}`,
    SK: 'APPLICATION'
  }),
  interviewRound: (applicationId: string, roundId: string) => ({
    PK: `APPLICATION#${applicationId}`,
    SK: `ROUND#${roundId}`
  }),
  offerRecord: (applicationId: string) => ({
    PK: `APPLICATION#${applicationId}`,
    SK: 'OFFER'
  }),
  notification: (userId: string, createdAt: string, notificationId: string) => ({
    PK: `USER#${userId}`,
    SK: `NOTIFICATION#${createdAt}#${notificationId}`
  }),
  notificationLookup: (notificationId: string) => ({
    PK: `NOTIFICATION#${notificationId}`,
    SK: 'META'
  }),
  wsConnection: (connectionId: string) => ({
    PK: `WSCONN#${connectionId}`,
    SK: 'META'
  }),
  userWsConnection: (userId: string, connectionId: string) => ({
    PK: `USER#${userId}`,
    SK: `WSCONN#${connectionId}`
  }),
  dashboardSummary: () => ({
    PK: 'STATS#SUMMARY',
    SK: 'APPLICATIONS'
  }),
  dashboardDaily: (dateYmd: string) => ({
    PK: 'STATS#DAILY',
    SK: dateYmd
  }),
  documentMeta: (documentId: string) => ({
    PK: `DOCUMENT#${documentId}`,
    SK: 'META'
  }),
  paymentOrder: (orderId: string) => ({
    PK: `PAYMENT#${orderId}`,
    SK: 'META'
  }),
  userPaymentHistory: (userId: string, createdAt: string, transactionId: string) => ({
    PK: `USER#${userId}`,
    SK: `PAYMENT#${createdAt}#${transactionId}`
  }),
  paymentTransactionLookup: (transactionId: string) => ({
    PK: `TXN#${transactionId}`,
    SK: 'META'
  }),
  userSubscription: (userId: string) => ({
    PK: `USER#${userId}`,
    SK: 'SUBSCRIPTION'
  }),
  paymentVerifyLock: (orderId: string) => ({
    PK: `LOCK#PAYMENT_VERIFY#${orderId}`,
    SK: 'VERIFIED'
  }),
  idempotency: (scope: string, key: string) => ({
    PK: `IDEMPOTENCY#${scope}#${key}`,
    SK: 'REQUEST'
  }),
  passwordReset: (emailHash: string) => ({
    PK: `PASSWORD_RESET#${emailHash}`,
    SK: 'CHALLENGE'
  }),
  auditEvent: (entityType: string, entityId: string, timestamp: string, eventId: string) => ({
    PK: `ENTITY#${entityType}#${entityId}`,
    SK: `AUDIT#${timestamp}#${eventId}`,
    GSI3PK: 'AUDIT#ALL',
    GSI3SK: `${timestamp}#${eventId}`
  }),
  chatMessage: (applicationId: string, createdAt: string, messageId: string) => ({
    PK: `APPLICATION#${applicationId}`,
    SK: `CHAT#${createdAt}#${messageId}`
  })
} as const;

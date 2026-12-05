import type { Role } from '../types/domain.js';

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
  auditEvent: (entityType: string, entityId: string, timestamp: string, eventId: string) => ({
    PK: `ENTITY#${entityType}#${entityId}`,
    SK: `AUDIT#${timestamp}#${eventId}`,
    GSI3PK: 'AUDIT#ALL',
    GSI3SK: `${timestamp}#${eventId}`
  })
} as const;

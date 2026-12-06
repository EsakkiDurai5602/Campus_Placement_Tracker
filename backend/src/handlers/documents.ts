import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import multer, { MulterError } from 'multer';
import { authenticateRequest } from '../auth/authMiddleware.js';
import { createCognitoJwtVerifier, type JwtVerifier } from '../auth/jwtVerifier.js';
import { assertPermission, assertRecruiterDriveAccess } from '../auth/rbac.js';
import { ApplicationRepository } from '../repositories/applicationRepository.js';
import { AuditRepository } from '../repositories/auditRepository.js';
import { DocumentRepository } from '../repositories/documentRepository.js';
import { DriveRepository } from '../repositories/driveRepository.js';
import { getDynamoDocClient } from '../repositories/dynamoClient.js';
import { UserRepository } from '../repositories/userRepository.js';
import {
  assertAllowedUploadMetadata,
  buildSafeS3Key,
  MAX_UPLOAD_BYTES,
  sanitizeFilename,
  sha256Hex,
  validateFileMagicBytes
} from '../services/fileValidation.js';
import { getEnv } from '../shared/env.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../shared/errors.js';
import { jsonSuccess } from '../shared/response.js';
import type { DocumentPurpose, DocumentRecord } from '../types/domain.js';
import { completeUploadSchema, uploadUrlSchema } from '../validation/documentAndPaymentSchemas.js';
import { parseJsonBody, withHttpErrorBoundary } from './httpUtils.js';

export type SignUrlFn = (
  client: S3Client,
  command: PutObjectCommand | GetObjectCommand,
  options: { expiresIn: number }
) => Promise<string>;

export interface DocumentsHandlerDeps {
  s3Client: Pick<S3Client, 'send'>;
  signUrl: SignUrlFn;
  docRepo: Pick<DocumentRepository, 'saveDocument' | 'getDocumentById' | 'markDocumentCompleted'>;
  userRepo: Pick<UserRepository, 'getUserById'>;
  driveRepo: Pick<DriveRepository, 'getDriveById'>;
  applicationRepo: Pick<ApplicationRepository, 'getApplicationById'>;
  auditRepo: Pick<AuditRepository, 'recordEvent'>;
  jwtVerifier: JwtVerifier;
}

const multerUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1
  }
}).single('file');

interface ParsedMultipartFile {
  file: Express.Multer.File;
  purpose: DocumentPurpose;
  relatedEntityId?: string | undefined;
}

async function parseMultipartWithMulter(event: APIGatewayProxyEventV2): Promise<ParsedMultipartFile> {
  const contentType = event.headers['content-type'] ?? event.headers['Content-Type'];
  if (!contentType || !contentType.toLowerCase().includes('multipart/form-data')) {
    throw new BadRequestError('Content-Type must be multipart/form-data.');
  }
  if (!event.body) {
    throw new BadRequestError('Multipart upload body is required.');
  }

  const rawBuffer = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64')
    : Buffer.from(event.body, 'utf8');

  const reqStream = Readable.from(rawBuffer) as Readable & {
    headers: Record<string, string>;
    file?: Express.Multer.File;
    body?: Record<string, string>;
  };
  reqStream.headers = {
    'content-type': contentType,
    'content-length': String(rawBuffer.byteLength)
  };

  await new Promise<void>((resolve, reject) => {
    multerUpload(reqStream as never, {} as never, (err: unknown) => {
      if (!err) {
        resolve();
        return;
      }
      if (err instanceof MulterError) {
        reject(new BadRequestError(`Upload rejected: ${err.message}`));
        return;
      }
      reject(err);
    });
  });

  if (!reqStream.file) {
    throw new BadRequestError('A single file field named "file" is required.');
  }

  const rawPurpose = reqStream.body?.purpose ?? 'RESUME';
  if (rawPurpose !== 'RESUME' && rawPurpose !== 'OFFER_LETTER' && rawPurpose !== 'CERTIFICATE') {
    throw new BadRequestError('Invalid document purpose.');
  }

  return {
    file: reqStream.file,
    purpose: rawPurpose,
    relatedEntityId: reqStream.body?.relatedEntityId
  };
}

export function createDocumentsHandler(deps: DocumentsHandlerDeps) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    const env = getEnv();
    return withHttpErrorBoundary(event, env.ALLOWED_WEB_ORIGINS, async (requestId, origin) => {
      const actor = await authenticateRequest(event, deps.jwtVerifier, deps.userRepo);
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;
      const documentId = event.pathParameters?.documentId;

      if (method === 'POST' && path.endsWith('/documents/upload')) {
        assertPermission(actor, 'document:upload');
        const { file, purpose, relatedEntityId } = await parseMultipartWithMulter(event);
        const safeMime = validateFileMagicBytes(file.buffer, file.mimetype, file.originalname);
        const safeName = sanitizeFilename(file.originalname);
        const docId = randomUUID();
        const s3Key = buildSafeS3Key(env.APP_ENV, actor.userId, docId, safeName);
        const sha256 = sha256Hex(file.buffer);

        await deps.s3Client.send(
          new PutObjectCommand({
            Bucket: env.DOCUMENTS_BUCKET_NAME,
            Key: s3Key,
            Body: file.buffer,
            ContentType: safeMime,
            ServerSideEncryption: 'AES256'
          })
        );

        const record: DocumentRecord = {
          documentId: docId,
          ownerUserId: actor.userId,
          purpose,
          ...(relatedEntityId ? { relatedEntityId } : {}),
          s3Key,
          filename: safeName,
          contentType: safeMime,
          sizeBytes: file.buffer.byteLength,
          sha256,
          status: 'READY',
          createdAt: new Date().toISOString()
        };

        await deps.docRepo.saveDocument(record);
        await deps.auditRepo.recordEvent({
          eventId: randomUUID(),
          actorUserId: actor.userId,
          actorRole: actor.role,
          action: 'DOCUMENT_UPLOADED_MULTER',
          entityType: 'DOCUMENT',
          entityId: docId,
          timestamp: record.createdAt,
          requestId,
          outcome: 'SUCCESS',
          diff: { purpose, contentType: safeMime, sizeBytes: record.sizeBytes }
        });

        return jsonSuccess(record, { requestId }, 201, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (method === 'POST' && path.endsWith('/documents/upload-url')) {
        assertPermission(actor, 'document:upload');
        const input = uploadUrlSchema.parse(parseJsonBody(event));
        const safeMime = assertAllowedUploadMetadata(
          input.contentType,
          input.filename,
          input.sizeBytes
        );
        const safeName = sanitizeFilename(input.filename);
        const docId = randomUUID();
        const s3Key = buildSafeS3Key(env.APP_ENV, actor.userId, docId, safeName);

        const record: DocumentRecord = {
          documentId: docId,
          ownerUserId: actor.userId,
          purpose: input.purpose,
          ...(input.relatedEntityId ? { relatedEntityId: input.relatedEntityId } : {}),
          s3Key,
          filename: safeName,
          contentType: safeMime,
          sizeBytes: input.sizeBytes,
          status: 'PENDING_UPLOAD',
          createdAt: new Date().toISOString()
        };
        await deps.docRepo.saveDocument(record);

        const uploadUrl = await deps.signUrl(
          deps.s3Client as S3Client,
          new PutObjectCommand({
            Bucket: env.DOCUMENTS_BUCKET_NAME,
            Key: s3Key,
            ContentType: safeMime
          }),
          { expiresIn: 60 }
        );

        return jsonSuccess(
          { document: record, uploadUrl, expiresInSeconds: 60 },
          { requestId },
          201,
          origin,
          env.ALLOWED_WEB_ORIGINS
        );
      }

      if (documentId && method === 'POST' && path.endsWith(`/documents/${documentId}/complete`)) {
        assertPermission(actor, 'document:upload');
        const input = completeUploadSchema.parse(parseJsonBody(event));
        const doc = await deps.docRepo.getDocumentById(documentId);
        if (!doc) {
          throw new NotFoundError('Document not found.');
        }
        if (doc.ownerUserId !== actor.userId && actor.role !== 'TPO') {
          throw new ForbiddenError();
        }

        const head = await deps.s3Client.send(
          new HeadObjectCommand({
            Bucket: env.DOCUMENTS_BUCKET_NAME,
            Key: doc.s3Key
          })
        );
        const actualSize = head.ContentLength ?? 0;
        const actualType = head.ContentType ?? '';
        assertAllowedUploadMetadata(actualType, doc.filename, actualSize);

        const updated = await deps.docRepo.markDocumentCompleted(
          documentId,
          actualSize,
          actualType,
          input.sha256
        );
        return jsonSuccess(updated, { requestId }, 200, origin, env.ALLOWED_WEB_ORIGINS);
      }

      if (
        documentId &&
        method === 'POST' &&
        path.endsWith(`/documents/${documentId}/download-url`)
      ) {
        assertPermission(actor, 'document:download');
        const doc = await deps.docRepo.getDocumentById(documentId);
        if (!doc) {
          throw new NotFoundError('Document not found.');
        }

        if (actor.role === 'STUDENT' && doc.ownerUserId !== actor.userId) {
          throw new ForbiddenError('You may only download your own documents.');
        }
        if (actor.role === 'RECRUITER' && doc.ownerUserId !== actor.userId) {
          let bodyAppId: string | undefined;
          if (event.body) {
            try {
              const parsed = parseJsonBody(event) as { applicationId?: unknown };
              if (typeof parsed.applicationId === 'string' && parsed.applicationId.trim()) {
                bodyAppId = parsed.applicationId.trim();
              }
            } catch {
              // Ignore invalid/empty optional body when falling back
            }
          }
          const targetAppId = doc.relatedEntityId ?? bodyAppId;
          if (!targetAppId) {
            throw new ForbiddenError();
          }
          const app = await deps.applicationRepo.getApplicationById(targetAppId);
          if (!app) {
            throw new ForbiddenError();
          }
          if (doc.relatedEntityId !== app.applicationId && app.resumeDocId !== doc.documentId) {
            throw new ForbiddenError();
          }
          const drive = await deps.driveRepo.getDriveById(app.driveId);
          assertRecruiterDriveAccess(actor, drive?.assignedRecruiterIds ?? []);
        }

        const downloadUrl = await deps.signUrl(
          deps.s3Client as S3Client,
          new GetObjectCommand({
            Bucket: env.DOCUMENTS_BUCKET_NAME,
            Key: doc.s3Key
          }),
          { expiresIn: 60 }
        );

        return jsonSuccess(
          { documentId: doc.documentId, downloadUrl, expiresInSeconds: 60 },
          { requestId },
          200,
          origin,
          env.ALLOWED_WEB_ORIGINS
        );
      }

      throw new NotFoundError('Route not found.');
    });
  };
}

let defaultHandler: ReturnType<typeof createDocumentsHandler> | null = null;

export async function handler(
  event: APIGatewayProxyEventV2
): Promise<APIGatewayProxyStructuredResultV2> {
  if (!defaultHandler) {
    const env = getEnv();
    const docClient = getDynamoDocClient(env.AWS_REGION);
    defaultHandler = createDocumentsHandler({
      s3Client: new S3Client({ region: env.AWS_REGION }),
      signUrl: (client, cmd, opts) => getSignedUrl(client, cmd, opts),
      docRepo: new DocumentRepository(docClient, env.DYNAMODB_TABLE_NAME),
      userRepo: new UserRepository(docClient, env.DYNAMODB_TABLE_NAME),
      driveRepo: new DriveRepository(docClient, env.DYNAMODB_TABLE_NAME),
      applicationRepo: new ApplicationRepository(docClient, env.DYNAMODB_TABLE_NAME),
      auditRepo: new AuditRepository(docClient, env.DYNAMODB_TABLE_NAME),
      jwtVerifier: createCognitoJwtVerifier({
        region: env.AWS_REGION,
        userPoolId: env.COGNITO_USER_POOL_ID,
        clientId: env.COGNITO_CLIENT_ID
      })
    });
  }
  return defaultHandler(event);
}

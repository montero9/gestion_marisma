import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import dotenv from 'dotenv';

dotenv.config();

const R2_ACCOUNT_ID = (process.env.R2_ACCOUNT_ID || '').trim();
const R2_ACCESS_KEY_ID = (process.env.R2_ACCESS_KEY_ID || '').trim();
const R2_SECRET_ACCESS_KEY = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
const R2_ENDPOINT =
  (process.env.R2_ENDPOINT || '').trim() ||
  (R2_ACCOUNT_ID ? `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : '');

export const R2_BUCKET_NAME = (process.env.R2_BUCKET_NAME || 'marismadocuments').trim();

export function isR2Configured(): boolean {
  return Boolean(R2_ENDPOINT && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_BUCKET_NAME);
}

if (!isR2Configured()) {
  console.warn(
    '[R2] ADVERTENCIA: Faltan variables de entorno de Cloudflare R2 (R2_ACCOUNT_ID/R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY o R2_BUCKET_NAME).'
  );
}

export const r2Client = new S3Client({
  region: 'auto',
  endpoint: R2_ENDPOINT || 'https://invalid.r2.cloudflarestorage.com',
  maxAttempts: 2,
  credentials: {
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
  },
  // Evita que AWS SDK v3 añada cabeceras de checksum CRC32 obligatorias en Presigned PUT URLs para navegadores
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
});

export function getR2EndpointOrigin(): string {
  try {
    return new URL(R2_ENDPOINT).origin;
  } catch {
    return 'https://*.r2.cloudflarestorage.com';
  }
}

function isNotFoundError(err: any): boolean {
  const status = err?.$metadata?.httpStatusCode;
  const name = err?.name || err?.Code;
  return status === 404 || name === 'NoSuchKey' || name === 'NotFound';
}

async function streamToBuffer(body: any): Promise<Buffer> {
  if (!body) return Buffer.alloc(0);
  if (Buffer.isBuffer(body)) return body;
  if (typeof body.transformToByteArray === 'function') {
    const bytes = await body.transformToByteArray();
    return Buffer.from(bytes);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array>) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function verifyR2Connection(): Promise<void> {
  await r2Client.send(
    new HeadBucketCommand({ Bucket: R2_BUCKET_NAME }),
    { abortSignal: AbortSignal.timeout(4500) }
  );
}

export async function uploadToR2(
  key: string,
  body: Buffer | Uint8Array,
  contentType: string
): Promise<void> {
  await r2Client.send(
    new PutObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: key,
      Body: body,
      ContentType: contentType,
    })
  );
}

export async function headR2Object(
  key: string
): Promise<{ contentType?: string; contentLength: number } | null> {
  try {
    const res = await r2Client.send(
      new HeadObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
      }),
      { abortSignal: AbortSignal.timeout(4500) }
    );
    return {
      contentType: res.ContentType,
      contentLength: res.ContentLength ?? 0,
    };
  } catch (err: any) {
    if (isNotFoundError(err)) return null;
    throw err;
  }
}

export async function downloadFromR2(
  key: string
): Promise<{ buffer: Buffer; contentType?: string; contentLength?: number } | null> {
  try {
    const res = await r2Client.send(
      new GetObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
      })
    );
    const buffer = await streamToBuffer(res.Body);
    return {
      buffer,
      contentType: res.ContentType,
      contentLength: res.ContentLength ?? buffer.length,
    };
  } catch (err: any) {
    if (isNotFoundError(err)) return null;
    throw err;
  }
}

export async function downloadRangeFromR2(
  key: string,
  start: number,
  end: number
): Promise<Buffer | null> {
  try {
    const res = await r2Client.send(
      new GetObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
        Range: `bytes=${start}-${end}`,
      })
    );
    return await streamToBuffer(res.Body);
  } catch (err: any) {
    if (isNotFoundError(err)) return null;
    throw err;
  }
}

export async function deleteFromR2(key: string): Promise<void> {
  if (!key) return;
  await r2Client.send(
    new DeleteObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: key,
    })
  );
}

export async function deleteManyFromR2(keys: string[]): Promise<void> {
  const cleanKeys = Array.from(new Set(keys.map((k) => k.trim()).filter(Boolean)));
  if (cleanKeys.length === 0) return;

  for (let i = 0; i < cleanKeys.length; i += 1000) {
    const batch = cleanKeys.slice(i, i + 1000);
    await r2Client.send(
      new DeleteObjectsCommand({
        Bucket: R2_BUCKET_NAME,
        Delete: {
          Objects: batch.map((Key) => ({ Key })),
          Quiet: true,
        },
      })
    );
  }
}

export async function listR2Objects(
  prefix?: string
): Promise<Array<{ key: string; size: number; lastModified?: Date }>> {
  const results: Array<{ key: string; size: number; lastModified?: Date }> = [];
  let continuationToken: string | undefined;

  do {
    const res = await r2Client.send(
      new ListObjectsV2Command({
        Bucket: R2_BUCKET_NAME,
        Prefix: prefix || undefined,
        ContinuationToken: continuationToken,
      }),
      { abortSignal: AbortSignal.timeout(4500) }
    );
    for (const item of res.Contents || []) {
      if (item.Key) {
        results.push({
          key: item.Key,
          size: item.Size ?? 0,
          lastModified: item.LastModified,
        });
      }
    }
    continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (continuationToken);

  return results;
}

export async function getPresignedUploadUrl(
  key: string,
  contentType: string,
  expiresIn = 300,
  contentLength?: number
): Promise<string> {
  const validContentLength =
    typeof contentLength === 'number' && Number.isInteger(contentLength) && contentLength > 0
      ? contentLength
      : undefined;

  return getSignedUrl(
    r2Client,
    new PutObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: key,
      ContentType: contentType,
      ...(validContentLength !== undefined ? { ContentLength: validContentLength } : {}),
    }),
    { expiresIn }
  );
}

export async function getPresignedDownloadUrl(
  key: string,
  options: { expiresIn?: number; downloadFilename?: string; contentType?: string } = {}
): Promise<string> {
  const { expiresIn = 600, downloadFilename, contentType } = options;
  const command = new GetObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    ...(contentType ? { ResponseContentType: contentType } : {}),
    ...(downloadFilename
      ? {
          ResponseContentDisposition: `attachment; filename="${downloadFilename.replace(/["\r\n]/g, '_')}"`,
        }
      : {}),
  });
  return getSignedUrl(r2Client, command, { expiresIn });
}

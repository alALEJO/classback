const { S3Client, PutObjectCommand, GetObjectCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const { config } = require("../config");

const b2Client = config.b2.enabled
  ? new S3Client({
      region: config.b2.region,
      endpoint: config.b2.endpoint,
      credentials: {
        accessKeyId: config.b2.accessKeyId,
        secretAccessKey: config.b2.secretAccessKey,
      },
      forcePathStyle: true,
    })
  : null;

async function putImage({ key, body, contentType }) {
  if (!b2Client) throw new Error("b2_not_configured");
  await b2Client.send(
    new PutObjectCommand({
      Bucket: config.b2.bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    })
  );
  return { bucket: config.b2.bucket, key };
}

async function signedGetUrl({ bucket, key, mimeType, originalName }) {
  if (!b2Client) throw new Error("b2_not_configured");
  const resolvedBucket = bucket || config.b2.bucket;
  if (!resolvedBucket || !key) throw new Error("b2_missing_bucket_or_key");
  // filename solo ASCII en la firma evita problemas con comillas/unicode en algunos navegadores
  const safeName = String(originalName || "image")
    .replace(/[^\w.\-]+/g, "_")
    .slice(0, 120);
  return await getSignedUrl(
    b2Client,
    new GetObjectCommand({
      Bucket: resolvedBucket,
      Key: key,
      ResponseContentType: mimeType,
      ResponseContentDisposition: `inline; filename="${safeName}"`,
    }),
    { expiresIn: config.b2.signedUrlTtlSeconds }
  );
}

module.exports = { b2Client, B2_ENABLED: config.b2.enabled, putImage, signedGetUrl };


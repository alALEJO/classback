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
  return await getSignedUrl(
    b2Client,
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseContentType: mimeType,
      ResponseContentDisposition: `inline; filename="${encodeURIComponent(originalName)}"`,
    }),
    { expiresIn: config.b2.signedUrlTtlSeconds }
  );
}

module.exports = { b2Client, B2_ENABLED: config.b2.enabled, putImage, signedGetUrl };


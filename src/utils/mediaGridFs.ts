import { GridFSBucket, MongoClient, ObjectId } from "mongodb";

const FALLBACK_DB_NAME = "etikacms";
const BUCKET_NAME = "media";

let cachedClientPromise: Promise<MongoClient> | null = null;

const getMongoURI = (): string => {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("MONGODB_URI is not configured.");
  }

  return uri;
};

const getDbName = (uri: string): string => {
  if (process.env.MONGODB_DB_NAME) {
    return process.env.MONGODB_DB_NAME;
  }

  try {
    const parsed = new URL(uri);
    const path = parsed.pathname.replace(/^\/+/, "");
    return path || FALLBACK_DB_NAME;
  } catch {
    return FALLBACK_DB_NAME;
  }
};

const getClient = async (): Promise<MongoClient> => {
  if (!cachedClientPromise) {
    const uri = getMongoURI();
    const client = new MongoClient(uri);
    cachedClientPromise = client.connect();
  }

  return cachedClientPromise;
};

const getBucket = async (): Promise<GridFSBucket> => {
  const uri = getMongoURI();
  const dbName = getDbName(uri);
  const client = await getClient();
  const db = client.db(dbName);
  return new GridFSBucket(db, { bucketName: BUCKET_NAME });
};

const toObjectId = (id: string): ObjectId => {
  if (!ObjectId.isValid(id)) {
    throw new Error("Invalid media file id.");
  }

  return new ObjectId(id);
};

export const saveMediaBuffer = async (args: {
  buffer: Buffer;
  filename: string;
  contentType?: string;
}): Promise<string> => {
  const bucket = await getBucket();

  return await new Promise<string>((resolve, reject) => {
    const uploadStream = bucket.openUploadStream(args.filename, {
      contentType: args.contentType,
      metadata: {
        uploadedAt: new Date().toISOString(),
      },
    });

    uploadStream.on("error", reject);
    uploadStream.on("finish", () => {
      resolve(uploadStream.id.toString());
    });

    uploadStream.end(args.buffer);
  });
};

export const readMediaBuffer = async (
  id: string,
): Promise<{
  buffer: Buffer;
  contentType?: string;
  filename?: string;
} | null> => {
  const bucket = await getBucket();
  const objectId = toObjectId(id);

  const fileDoc = await bucket.find({ _id: objectId }).next();
  if (!fileDoc) {
    return null;
  }

  const chunks: Buffer[] = [];

  await new Promise<void>((resolve, reject) => {
    const downloadStream = bucket.openDownloadStream(objectId);

    downloadStream.on("data", (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });

    downloadStream.on("error", reject);
    downloadStream.on("end", () => resolve());
  });

  return {
    buffer: Buffer.concat(chunks),
    contentType: fileDoc.contentType,
    filename: fileDoc.filename,
  };
};

export const deleteMediaBuffer = async (id: string): Promise<void> => {
  const bucket = await getBucket();
  const objectId = toObjectId(id);

  try {
    await bucket.delete(objectId);
  } catch (error: unknown) {
    // Ignore if already deleted or not found.
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: unknown }).code === 26
    ) {
      return;
    }

    throw error;
  }
};

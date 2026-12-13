import type { Payload, Where } from "payload";

// Thin, loosely typed wrappers around Payload's Local API.
// They keep the booking code compiling before `payload generate:types` has been re-run,
// and always bypass access control: every caller is trusted server code that has already
// checked who is asking.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Doc = Record<string, any> & { id: string };

type FindOptions = { limit?: number; sort?: string };

export async function find(
  payload: Payload,
  collection: string,
  where: Where,
  options: FindOptions = {},
): Promise<Doc[]> {
  const result = await payload.find({
    collection: collection as never,
    where,
    limit: options.limit ?? 200,
    ...(options.sort ? { sort: options.sort } : {}),
    depth: 0,
    overrideAccess: true,
  });
  return result.docs as unknown as Doc[];
}

export async function findOne(payload: Payload, collection: string, where: Where): Promise<Doc | null> {
  const docs = await find(payload, collection, where, { limit: 1 });
  return docs[0] ?? null;
}

export async function findById(payload: Payload, collection: string, id: string): Promise<Doc | null> {
  try {
    const doc = await payload.findByID({
      collection: collection as never,
      id,
      depth: 0,
      overrideAccess: true,
    });
    return (doc as unknown as Doc) ?? null;
  } catch {
    return null;
  }
}

export async function count(payload: Payload, collection: string, where: Where): Promise<number> {
  const result = await payload.count({ collection: collection as never, where, overrideAccess: true });
  return result.totalDocs;
}

export async function create(payload: Payload, collection: string, data: Record<string, unknown>): Promise<Doc> {
  const doc = await payload.create({
    collection: collection as never,
    data: data as never,
    depth: 0,
    overrideAccess: true,
  });
  return doc as unknown as Doc;
}

export async function update(
  payload: Payload,
  collection: string,
  id: string,
  data: Record<string, unknown>,
): Promise<Doc> {
  const doc = await payload.update({
    collection: collection as never,
    id,
    data: data as never,
    depth: 0,
    overrideAccess: true,
  });
  return doc as unknown as Doc;
}

export async function remove(payload: Payload, collection: string, id: string): Promise<void> {
  await payload.delete({ collection: collection as never, id, overrideAccess: true });
}

export async function readGlobal(payload: Payload, slug: string): Promise<Record<string, unknown>> {
  try {
    const doc = await payload.findGlobal({ slug: slug as never, depth: 0, overrideAccess: true });
    return (doc ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** A relationship value is an id, or the related document when it was populated. */
export function relId(value: unknown): string | null {
  if (typeof value === "string" && value) return value;
  if (typeof value === "number") return String(value);
  if (value && typeof value === "object" && "id" in value) {
    const id = (value as { id: unknown }).id;
    return id == null ? null : String(id);
  }
  return null;
}

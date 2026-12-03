"use client"

/* Demo stand-in for encrypted object storage: uploaded document bytes live in the
 * browser's IndexedDB, keyed by document id + version, so they survive reloads.
 * In production this is S3-compatible storage behind a signed URL. */

const DB_NAME = "logistics-erp-file-vault"
const STORE = "files"

export interface StoredFile {
  name: string
  type: string
  size: number
  blob: Blob
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE))
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export const fileKey = (docId: string, version: number) => `${docId}:v${version}`

export function putFile(key: string, file: File): Promise<IDBValidKey> {
  const v: StoredFile = { name: file.name, type: file.type, size: file.size, blob: file }
  return tx("readwrite", (s) => s.put(v, key))
}

export async function getFile(key: string): Promise<StoredFile | undefined> {
  try {
    return await tx<StoredFile | undefined>("readonly", (s) => s.get(key) as IDBRequest<StoredFile | undefined>)
  } catch {
    return undefined
  }
}

/** Hex SHA-256 of the file's bytes (what the vault records for tamper evidence). */
export async function sha256(file: Blob): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", await file.arrayBuffer())
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("")
}

export const ACCEPTED = ".pdf,.jpg,.jpeg,.png,.tif,.tiff,application/pdf,image/jpeg,image/png,image/tiff"
export const MAX_BYTES = 25 * 1024 * 1024

import type { CloudbaseSessionAuth } from '../auth/cloudbase-session'
import type { CloudFunctionCaller } from '../utils/assetUpload'

export interface RemoteAuth extends CloudbaseSessionAuth {
  refreshSession: (token?: string) => Promise<unknown>
  signOut: () => Promise<unknown>
}

export interface RemoteApp extends CloudFunctionCaller {
  getTempFileURL: (options: { fileList: string[] }) => Promise<{ fileList: { tempFileURL: string }[] }>
  uploadFile: (options: { cloudPath: string, filePath: File }) => Promise<{ fileID: string }>
  database: () => RemoteDatabase
}

interface RemoteDatabase {
  collection: (name: string) => Collection
  command: Record<string, (...args: unknown[]) => unknown>
}

interface Collection {
  where: (filter: unknown) => Collection
  doc: (id: string) => Collection
  orderBy: (field: string, direction: string) => Collection
  limit: (size: number) => Collection
  skip: (count: number) => Collection
  get: () => Promise<{ data: unknown[] }>
  add: (data: unknown) => Promise<{ id: string }>
  update: (data: unknown) => Promise<{ updated: number }>
  remove: () => Promise<{ deleted: number }>
  set: (data: unknown) => Promise<unknown>
  count: () => Promise<{ total: number }>
  watch: (options: unknown) => { close: () => void }
}

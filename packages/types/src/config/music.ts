import type { AdvMusicBrief, AdvMusicUsage } from '../audio/music'

export type AdvMusicGenerationFormat = 'mp3' | 'wav'

export interface AdvMusicCostEstimate {
  currency: string
  /** Integer millionths of a currency unit, avoiding floating point budgets. */
  amountMicros: number
}

export interface AdvMusicModelCapability {
  id: string
  formats: readonly AdvMusicGenerationFormat[]
  minDurationSeconds?: number
  maxDurationSeconds?: number
  supportsInstrumental: boolean
  supportsLyrics: boolean
  supportsAsyncPolling: boolean
  /** Null when the provider cannot give a reliable pre-flight cost estimate. */
  estimatedCost: AdvMusicCostEstimate | null
}

export interface AdvMusicCapabilities {
  backend: 'local' | 'cloud'
  generation: boolean
  query: boolean
  cancel: boolean
  models: readonly AdvMusicModelCapability[]
}

export interface AdvMusicDoctorResult {
  provider: string
  supported: boolean
  ready: boolean
  checks: Array<{
    id: string
    status: 'pass' | 'warn' | 'fail'
    message: string
  }>
}

export interface AdvMusicContext {
  root: string
  signal?: AbortSignal
  onProgress?: (message: string) => void
}

export interface AdvMusicGenerationRequest extends AdvMusicContext {
  model: string
  usage: AdvMusicUsage
  brief: AdvMusicBrief
  format: AdvMusicGenerationFormat
  idempotencyKey: string
  /** Optional async background mode when supported by the model/provider. */
  background?: boolean
}

export interface AdvMusicCandidate {
  id: string
  providerId: string
  model: string
  format: AdvMusicGenerationFormat
  mimeType: string
  path: string
  sha256: string
  bytes: number
  durationSeconds?: number
  sampleRate?: number
  interactionId?: string
  inputFingerprint?: string
}

export type AdvMusicGenerationDispatchResult
  = | { status: 'completed', candidate: AdvMusicCandidate, remoteJobId?: string }
    | { status: 'running', remoteJobId: string }

export type AdvMusicProviderQueryResult
  = | { status: 'running' | 'unknown' | 'not-started' | 'failed' | 'cancelled', errorCode?: string }
    | { status: 'completed', candidate: AdvMusicCandidate, remoteJobId?: string }

export interface AdvMusicProvider {
  id: string
  label: string
  capabilities: AdvMusicCapabilities
  doctor?: (context: AdvMusicContext) => Promise<AdvMusicDoctorResult>
  generate: (request: AdvMusicGenerationRequest) => Promise<AdvMusicGenerationDispatchResult>
  query?: (remoteJobId: string, context: AdvMusicContext) => Promise<AdvMusicProviderQueryResult>
  cancel?: (remoteJobId: string, context: AdvMusicContext) => Promise<{ cancelled: boolean }>
}

/** Author-only music provider configuration; excluded from player bundles. */
export interface AdvAuthoringMusicConfig {
  defaultProvider?: string
  defaultModel?: string
  providers?: AdvMusicProvider[]
}

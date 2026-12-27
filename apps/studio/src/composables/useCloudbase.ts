import type { InjectionKey } from 'vue'
import type { RemoteApp, RemoteAuth } from '@/types/remote'
import { inject } from 'vue'

export const cloudbaseAppInjectionKey: InjectionKey<RemoteApp> = Symbol('cloudbase:app')
export const cloudbaseAuthInjectionKey: InjectionKey<RemoteAuth> = Symbol('cloudbase:auth')

export function useCloudbaseApp() {
  const $cloudbase = inject(cloudbaseAppInjectionKey, undefined)
  if (!$cloudbase)
    throw new Error('cloudbase is not provided')
  return $cloudbase
}

export function useCloudbaseAuth() {
  const $cloudbaseAuth = inject(cloudbaseAuthInjectionKey, undefined)
  if (!$cloudbaseAuth)
    throw new Error('cloudbaseAuth is not provided')
  return $cloudbaseAuth
}

export function useCloudbase() {
  const app = useCloudbaseApp()
  const auth = useCloudbaseAuth()
  return { app, auth }
}

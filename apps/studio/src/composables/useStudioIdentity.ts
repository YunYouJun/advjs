import type { InjectionKey } from 'vue'
import type { StudioIdentityCoordinator } from '../auth/identity-coordinator'
import { inject } from 'vue'

type StudioIdentity = Pick<StudioIdentityCoordinator, 'configured' | 'login' | 'logout' | 'refresh'>
  & Partial<Pick<StudioIdentityCoordinator, 'sessionAuth'>>

export const studioIdentityInjectionKey: InjectionKey<StudioIdentity> = Symbol('studio:identity')
export function useStudioIdentity() {
  return inject(studioIdentityInjectionKey, undefined)
}

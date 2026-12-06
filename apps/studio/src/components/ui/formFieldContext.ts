import type { InjectionKey } from 'vue'

export interface StudioFormFieldContext {
  controlId: string
  labelId: string
}

export const STUDIO_FORM_FIELD_KEY: InjectionKey<StudioFormFieldContext> = Symbol('studio-form-field')

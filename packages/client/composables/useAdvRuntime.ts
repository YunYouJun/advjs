import type {
  AdvRuntime,
  AdvRuntimeOptions,
  AdvRuntimePlugin,
  RuntimeTraceSubscriber,
} from '@advjs/core'
import type {
  JsonObject,
  JsonPrimitive,
  JsonValue,
  RuntimeAddress,
  RuntimeEffect,
  RuntimeNode,
  RuntimeProgram,
  RuntimeSnapshot,
  RuntimeState,
  RuntimeTraceEntry,
  RuntimeUpdate,
} from '@advjs/types'
import type { Ref } from 'vue'
import { createAdvRuntime } from '@advjs/core'
import { readonly, shallowRef } from 'vue'
import { createProgramView } from '../runtime/program-view'

export interface AdvRuntimeHostInstallOptions {
  initialVariables?: JsonObject
  maxCheckpoints?: number
  maxTraceEntries?: number | null
  now?: () => number
  plugins?: readonly AdvRuntimePlugin[]
}

export interface CreateAdvRuntimeHostOptions extends AdvRuntimeHostInstallOptions {
  program: RuntimeProgram
  /** Publish the same deeply frozen program to onState until the next install. Defaults to a fresh copy. */
  shareProgram?: boolean
  onEffects?: (effects: readonly RuntimeEffect[], state: Readonly<RuntimeState>) => void
  onState?: (
    state: Readonly<RuntimeState>,
    current: RuntimeNode | undefined,
    program: RuntimeProgram,
    effects: readonly RuntimeEffect[],
  ) => void
}

// Stop at JSON values. Recursively expanding Vue's DeepReadonly through the
// arrays in JsonValue otherwise exhausts TypeScript when reading variables.
type ReadonlyJsonValue = JsonPrimitive | readonly ReadonlyJsonValue[] | { readonly [key: string]: ReadonlyJsonValue }
type RuntimeView<T> = JsonValue extends T
  ? ReadonlyJsonValue | Extract<T, undefined>
  : { readonly [K in keyof T]: RuntimeView<T[K]> }
type RuntimeRef<T> = Readonly<Ref<RuntimeView<T>>>

function readonlyRuntimeRef<T extends RuntimeState | RuntimeNode | RuntimeProgram | undefined>(value: Ref<T>): RuntimeRef<T> {
  return readonly(value) as RuntimeRef<T>
}

export interface AdvRuntimeHost {
  readonly state: RuntimeRef<RuntimeState>
  readonly current: RuntimeRef<RuntimeNode | undefined>
  readonly program: RuntimeRef<RuntimeProgram | undefined>
  install: (program: RuntimeProgram, options?: AdvRuntimeHostInstallOptions) => void
  start: () => Promise<RuntimeUpdate>
  next: () => Promise<RuntimeUpdate>
  choose: (choiceId: string) => Promise<RuntimeUpdate>
  completeActivity: (result: JsonValue) => Promise<RuntimeUpdate>
  go: (target: RuntimeAddress | string) => Promise<RuntimeUpdate>
  timeline: AdvRuntime['timeline']
  rewind: AdvRuntime['rewind']
  back: () => RuntimeUpdate
  forward: () => RuntimeUpdate
  snapshot: () => RuntimeSnapshot
  restore: (snapshot: RuntimeSnapshot) => RuntimeUpdate
  trace: () => RuntimeTraceEntry[]
  subscribeTrace: (subscriber: RuntimeTraceSubscriber) => () => void
  dispose: () => void
}

function initialState(program: RuntimeProgram): RuntimeState {
  return {
    status: 'idle',
    cursor: structuredClone(program.entry),
    variables: {},
    stage: { background: '', audio: { bgm: null, ambience: {} }, cg: '', tachies: {} },
    choices: [],
    visited: [],
  }
}

export function createAdvRuntimeHost(options: CreateAdvRuntimeHostOptions): AdvRuntimeHost {
  const state = shallowRef<RuntimeState>(initialState(options.program))
  const current = shallowRef<RuntimeNode>()
  const program = shallowRef<RuntimeProgram>()
  let runtime: AdvRuntime | undefined
  let unsubscribe: (() => void) | undefined
  let unsubscribeTrace: (() => void) | undefined
  const traceSubscribers = new Set<RuntimeTraceSubscriber>()

  const sync = (effects: readonly RuntimeEffect[] = []) => {
    if (!runtime || !program.value)
      return
    state.value = runtime.state
    current.value = runtime.current
    options.onState?.(state.value, current.value, options.shareProgram ? program.value : structuredClone(program.value), effects)
  }

  const requireRuntime = (): AdvRuntime => {
    if (!runtime)
      throw new Error('ADV_RUNTIME_NOT_INSTALLED: Install a RuntimeProgram first')
    return runtime
  }

  const install = (
    installedProgram: RuntimeProgram,
    installOptions: AdvRuntimeHostInstallOptions = {},
  ) => {
    unsubscribe?.()
    unsubscribeTrace?.()
    program.value = options.shareProgram ? createProgramView(installedProgram) : structuredClone(installedProgram)
    const runtimeOptions: AdvRuntimeOptions = {
      program: installedProgram,
      initialVariables: installOptions.initialVariables ?? options.initialVariables,
      maxCheckpoints: installOptions.maxCheckpoints ?? options.maxCheckpoints,
      maxTraceEntries: installOptions.maxTraceEntries !== undefined ? installOptions.maxTraceEntries : options.maxTraceEntries,
      now: installOptions.now ?? options.now,
      plugins: installOptions.plugins ?? options.plugins,
    }
    runtime = createAdvRuntime(runtimeOptions)
    unsubscribe = runtime.subscribe((nextState, effects) => {
      options.onEffects?.(effects, nextState)
      sync(effects)
    })
    unsubscribeTrace = runtime.subscribeTrace((entry) => {
      for (const subscriber of traceSubscribers)
        subscriber(structuredClone(entry))
    })
    sync()
  }

  install(options.program)

  return {
    state: readonlyRuntimeRef(state),
    current: readonlyRuntimeRef(current),
    program: readonlyRuntimeRef(program),
    install,
    start: () => requireRuntime().start(),
    next: () => requireRuntime().next(),
    choose: choiceId => requireRuntime().choose(choiceId),
    completeActivity: result => requireRuntime().completeActivity(result),
    go: target => requireRuntime().go(target),
    timeline: () => requireRuntime().timeline(),
    rewind: id => requireRuntime().rewind(id),
    back: () => requireRuntime().back(),
    forward: () => requireRuntime().forward(),
    snapshot: () => requireRuntime().snapshot(),
    restore: snapshot => requireRuntime().restore(snapshot),
    trace: () => requireRuntime().trace(),
    subscribeTrace(subscriber) {
      traceSubscribers.add(subscriber)
      return () => traceSubscribers.delete(subscriber)
    },
    dispose() {
      unsubscribe?.()
      unsubscribeTrace?.()
      unsubscribe = undefined
      unsubscribeTrace = undefined
      traceSubscribers.clear()
      runtime = undefined
    },
  }
}

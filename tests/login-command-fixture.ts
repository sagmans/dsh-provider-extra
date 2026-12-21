/** Shared scripted UI and host fixtures for provider sign-in command specs. */

import assert from 'node:assert/strict'
import type { CommandInvocation } from '@deepseek-ai/dsh-commands'
import type { AskUserQuestionAnswer, AskUserQuestionItem } from '@deepseek-ai/dsh-user-questions'
import type { AuthInteraction } from '@earendil-works/pi-ai'
import type {
  DeclaredReference,
  LoginAuthType,
  LoginChoice,
  LoginCommandHost,
} from '../src/login-contract.ts'
import type { RouteDeclaration } from '../src/login-route.ts'

/** What the command hands the session UI. */
export type AskRequest = Parameters<LoginCommandHost['ask']>[0]

const CODEX: LoginChoice = {
  providerId: 'openai-codex',
  providerName: 'ChatGPT (Codex)',
  authType: 'oauth',
  methodLabel: 'Sign in with ChatGPT',
}
const ANTHROPIC_SUBSCRIPTION: LoginChoice = {
  providerId: 'anthropic',
  providerName: 'Anthropic',
  authType: 'oauth',
  methodLabel: 'Anthropic (Claude Pro/Max)',
}
const ANTHROPIC_KEY: LoginChoice = {
  providerId: 'anthropic',
  providerName: 'Anthropic',
  authType: 'api_key',
  methodLabel: 'Anthropic API key',
}
export const LOGIN_TEST_CHOICES = [CODEX, ANTHROPIC_SUBSCRIPTION, ANTHROPIC_KEY]

/** One answer a scripted UI gives when asked: a fixed answer, or a reaction to the request. */
export type ScriptedAnswer =
  | AskUserQuestionAnswer
  | ((request: AskRequest) => AskUserQuestionAnswer | Promise<AskUserQuestionAnswer>)

/** The session UI as a script: every question is recorded and answered in turn. */
export class FakeUi {
  readonly questions: AskUserQuestionItem[] = []
  readonly signals: (AbortSignal | undefined)[] = []
  private readonly script: ScriptedAnswer[]

  constructor(script: ScriptedAnswer[]) {
    this.script = [...script]
  }

  readonly ask = async (request: AskRequest): Promise<AskUserQuestionAnswer> => {
    const question = request.questions[0]
    assert.notEqual(question, undefined, 'the command asked no question')
    this.questions.push(question as AskUserQuestionItem)
    this.signals.push(request.signal)
    const next = this.script.shift()
    if (next === undefined) throw new Error(`unexpected question: ${String(question?.question)}`)
    return typeof next === 'function' ? await next(request) : next
  }

  /** Questions still unanswered, as a failed expectation reads better than a hang. */
  get pending(): number {
    return this.script.length
  }
}

/** An answer that picks labels for one question id. */
export function picks(id: string, ...labels: string[]): AskUserQuestionAnswer {
  return { answers: [{ id, selected: labels }] }
}

/** An answer that types free text for one question id. */
export function types(id: string, custom: string): AskUserQuestionAnswer {
  return { answers: [{ id, selected: [], custom }] }
}

/** The label the picker shows for one choice. */
export function pickerLabel(_ui: FakeUi, label: string): ScriptedAnswer {
  return (request) => {
    const options = request.questions[0]?.options ?? []
    assert.ok(
      options.some((option) => option.label === label),
      `no option labelled ${label}`,
    )
    return picks(request.questions[0]?.id ?? '', label)
  }
}

/** An answer that stays pending until the question is withdrawn. */
export function waitsForWithdrawal(seen: { aborted?: boolean }): ScriptedAnswer {
  return (request) =>
    new Promise<AskUserQuestionAnswer>((_, reject) => {
      const signal = request.signal
      if (signal === undefined) {
        reject(new Error('the waiting question carried no signal'))
        return
      }
      signal.addEventListener(
        'abort',
        () => {
          seen.aborted = true
          reject(new Error('withdrawn'))
        },
        { once: true },
      )
    })
}

/** A host over the given choices and UI, recording every sign-in it runs. */
export function makeLoginHost(
  ui: FakeUi,
  options: {
    choices?: readonly LoginChoice[]
    login?: (choice: LoginChoice, interaction: AuthInteraction) => Promise<void>
    stored?: Map<string, LoginAuthType>
    /** Declared route references the composition resolves, for the status view. */
    references?: Map<string, DeclaredReference>
    /** A flow that resolves without persisting is the case the command must catch. */
    persist?: boolean
    /** What the route declaration found, so each notice can be asserted. */
    route?: RouteDeclaration
  } = {},
): { host: LoginCommandHost; logins: LoginChoice[]; stored: Map<string, LoginAuthType> } {
  const logins: LoginChoice[] = []
  const stored = options.stored ?? new Map<string, LoginAuthType>()
  const persist = options.persist ?? true
  const host: LoginCommandHost = {
    choices: () => options.choices ?? LOGIN_TEST_CHOICES,
    login: async (choice, interaction) => {
      logins.push(choice)
      if (options.login !== undefined) await options.login(choice, interaction)
      if (persist) stored.set(choice.providerId, choice.authType)
      return options.route ?? 'present'
    },
    stored: async (providerId) => stored.get(providerId),
    reference: async (providerId) => options.references?.get(providerId),
    ask: ui.ask,
  }
  return { host, logins, stored }
}

/** A command invocation carrying raw input, as the registry would derive it. */
export function loginInvocation(rawInput: string): CommandInvocation {
  return {
    commandId: 'command-1',
    agent: { id: 'agent-1' },
    rawInput,
    attachments: [],
    signal: new AbortController().signal,
  } as unknown as CommandInvocation
}

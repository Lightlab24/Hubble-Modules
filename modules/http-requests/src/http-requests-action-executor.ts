import { connectionCandidates } from '@hubble/module-contracts/settings'
import type { GenericHttpActionDefinition, GenericHttpConnectionDefinition } from './config.js'
import { ConnectionDefinitionsSchema } from './config.js'

import {
  ActionAbortedError,
  type ActionExecutionContext,
  type AdapterActionResult,
  type TypedActionExecutor,
} from '@hubble/module-contracts/execution'
import {
  HttpRequestsClientError,
  type HttpRequestsClientContract,
  type HttpRequestsClientErrorCode,
  type HttpRequestsInput,
} from './http-requests-client.js'

type StableHttpRequestsFailureCode = Exclude<HttpRequestsClientErrorCode, 'aborted'>

/**
 * What the operator reads as a failed press. Each says what happened and, where there is
 * something to do, what: the status the endpoint answered with, or the cell or setting to
 * change. Nothing from the request itself (address, headers, body) is repeated.
 */
export function failureMessage(
  error: Pick<HttpRequestsClientError, 'code' | 'detail'>,
  requestTimeoutMs: number,
): string {
  switch (error.code as StableHttpRequestsFailureCode) {
    case 'generic_http_invalid_target':
      return error.detail.cell === 'headers'
        ? 'Headers must be a JSON object, such as {"Authorization": "Bearer abc"}. Check the Headers cell.'
        : error.detail.cell === 'content-type'
          ? 'Content type is not one HTTP Requests can send. Choose one from the Content Type list.'
          : error.detail.cell === 'proxy'
            ? "Proxy address must start with http:// or https://. Check this connection's settings."
            : "The request address is not valid. Check the Request Target cell and this connection's Base URL."
    case 'generic_http_target_blocked':
      return 'This address is not allowed.'
    case 'generic_http_dns_failed':
      return 'The address name was not found. Check the spelling, or use an IP address.'
    case 'generic_http_timeout':
      return `No answer within ${requestTimeoutMs} ms. Check the address, or raise Request timeout.`
    case 'generic_http_tls_failed':
      return "The endpoint's certificate is not trusted. For a trusted device with its own certificate, turn off Verify TLS certificate in this connection's settings."
    case 'generic_http_redirect_blocked':
      return 'The endpoint redirected too many times. Use the address it redirects to.'
    case 'generic_http_rejected':
      return error.detail.statusCode === undefined
        ? 'The endpoint refused the request.'
        : `The endpoint answered ${error.detail.statusCode}.`
    case 'generic_http_capacity_exceeded':
      return 'Too many requests are still waiting. Try again in a moment.'
    case 'generic_http_unavailable':
      return 'The endpoint did not answer. Check that it is on and the address is right.'
    case 'generic_http_protocol_error':
      return 'The endpoint sent an answer that is not valid HTTP. For an old device, turn on Allow legacy HTTP headers.'
  }
}

/** A sent request's result, with the status the endpoint answered where there was one. */
export type HttpRequestsActionResult = AdapterActionResult & { readonly statusCode?: number }

export class HttpRequestsActionExecutor implements TypedActionExecutor<GenericHttpActionDefinition> {
  readonly #connections: ReadonlyMap<string, GenericHttpConnectionDefinition>

  constructor(
    values: readonly unknown[],
    private readonly client: Pick<HttpRequestsClientContract, 'request'>,
  ) {
    const connections = ConnectionDefinitionsSchema.parse(
      connectionCandidates(values, 'generic-http'),
    )
    const enabledConnections = new Map<string, GenericHttpConnectionDefinition>()
    for (const connection of connections) {
      if (connection.type !== 'generic-http' || !connection.enabled) continue
      enabledConnections.set(
        connection.connectionId,
        Object.freeze(structuredClone(connection)),
      )
    }
    this.#connections = enabledConnections
  }

  async execute(
    action: GenericHttpActionDefinition,
    context: ActionExecutionContext,
  ): Promise<HttpRequestsActionResult> {
    if (context.signal.aborted) throw new ActionAbortedError()

    const connection = this.#connections.get(action.connectionId)
    if (connection === undefined) {
      return failure(
        'generic_http_unconfigured',
        'This HTTP Requests connection is off or missing. Check Module Connections.',
      )
    }

    try {
      const response = await this.client.request(
        requestInput(action, connection, context.signal),
      )
      return response ? { outcome: 'success', statusCode: response.statusCode } : { outcome: 'success' }
    } catch (error: unknown) {
      if (error instanceof HttpRequestsClientError) {
        if (error.code === 'aborted') throw new ActionAbortedError()
        return failure(error.code, failureMessage(error, connection.requestTimeoutMs))
      }
      return failure(
        'generic_http_protocol_error',
        'The request could not be sent. Press again; if it repeats, restart Hubble.',
      )
    }
  }
}

function requestInput(
  action: GenericHttpActionDefinition,
  connection: GenericHttpConnectionDefinition,
  signal: AbortSignal,
): HttpRequestsInput {
  const common = {
    baseUrl: connection.baseUrl,
    proxyAddress: connection.proxyAddress,
    rejectUnauthorized: connection.rejectUnauthorized,
    insecureHTTPParser: connection.insecureHTTPParser,
    requestTimeoutMs: connection.requestTimeoutMs,
    requestTarget: action.requestTarget,
    header: action.header,
    signal,
  } as const

  switch (action.type) {
    case 'generic-http.get':
      return { ...common, method: 'GET' }
    case 'generic-http.post':
      return {
        ...common,
        method: 'POST',
        body: action.body,
        contenttype: action.contenttype,
      }
    case 'generic-http.put':
      return {
        ...common,
        method: 'PUT',
        body: action.body,
        contenttype: action.contenttype,
      }
    case 'generic-http.patch':
      return {
        ...common,
        method: 'PATCH',
        body: action.body,
        contenttype: action.contenttype,
      }
    case 'generic-http.delete':
      return { ...common, method: 'DELETE', body: action.body }
  }
}

function failure(
  errorCode: Extract<AdapterActionResult, { outcome: 'failure' }>['errorCode'],
  errorMessage: string,
): AdapterActionResult {
  return { outcome: 'failure', errorCode, errorMessage }
}

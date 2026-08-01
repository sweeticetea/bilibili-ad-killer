export type AIServiceErrorKind =
    | 'http_400_invalid_model'
    | 'http_400_model_not_found'
    | 'http_400_unsupported_feature'
    | 'http_401'
    | 'http_403'
    | 'http_5xx'
    | 'http_other'
    | 'timeout'
    | 'tls'
    | 'cors'
    | 'network'
    | 'unknown';

export interface AIServiceErrorOptions {
    kind: AIServiceErrorKind;
    status?: number;
    responseText?: string;
    targetUrl?: string;
    cause?: unknown;
}

export interface AIServiceToastMessages {
    aiServiceFailed?: string;
    aiServiceInvalidModel?: string;
    aiServiceModelNotFound?: string;
    aiServiceStructuredOutputUnsupported?: string;
    aiServiceAuthFailed?: string;
    aiServiceForbidden?: string;
    aiServiceServerError?: string;
    aiServiceTlsFailed?: string;
    aiServiceCorsFailed?: string;
    aiServiceTimeout?: string;
    aiServiceNetworkFailed?: string;
}

export class AIServiceRequestError extends Error {
    kind: AIServiceErrorKind;
    status?: number;
    responseText?: string;
    targetUrl?: string;
    cause?: unknown;

    constructor(message: string, options: AIServiceErrorOptions) {
        super(message);
        this.name = 'AIServiceRequestError';
        this.kind = options.kind;
        this.status = options.status;
        this.responseText = options.responseText;
        this.targetUrl = options.targetUrl;
        this.cause = options.cause;
    }
}

function normalizeText(inputValue?: string): string {
    return (inputValue || '').trim().toLowerCase();
}

function extractErrorMessage(error: unknown): string {
    if (error instanceof Error) {
        return error.message;
    }

    if (typeof error === 'string') {
        return error;
    }

    if (error === null || error === undefined) {
        return '';
    }

    try {
        return JSON.stringify(error);
    } catch {
        return String(error);
    }
}

function isAbortError(error: unknown): boolean {
    if (!error || typeof error !== 'object') {
        return false;
    }

    return (error as { name?: string }).name === 'AbortError';
}

function extractStatusCode(error: unknown): number | undefined {
    if (!error || typeof error !== 'object') {
        return undefined;
    }

    const candidate = (error as { status?: unknown; statusCode?: unknown }).status
        ?? (error as { statusCode?: unknown }).statusCode;
    const normalizedStatus = Number(candidate);
    return Number.isInteger(normalizedStatus) ? normalizedStatus : undefined;
}

function extractResponseText(error: unknown): string | undefined {
    if (!error || typeof error !== 'object') {
        return undefined;
    }

    const candidateValues: unknown[] = [
        (error as { responseText?: unknown }).responseText,
        (error as { details?: unknown }).details,
        (error as { body?: unknown }).body,
        (error as { error?: unknown }).error,
    ];

    for (const candidate of candidateValues) {
        if (typeof candidate === 'string' && candidate.trim()) {
            return candidate;
        }

        if (candidate && typeof candidate === 'object') {
            try {
                return JSON.stringify(candidate);
            } catch {
                return String(candidate);
            }
        }
    }

    return undefined;
}

function isStructuredOutputCompatibilityText(normalizedText: string): boolean {
    const mentionsStructuredOutput = /\bresponsejsonschema\b|\bresponse_json_schema\b|\bresponseschema\b|\bresponse_schema\b|\bresponsemimetype\b|\bresponse_mime_type\b|\bresponseformat\b|\bresponse_format\b|application\/json|\bjson object\b|\bjson schema\b|\bstructured output\b/.test(normalizedText);
    const mentionsUnsupportedBehavior = /\bunsupported\b|\bnot supported\b|\bdoes not support\b|\bonly supported\b|\binvalid argument\b|\bunknown field\b|\bnot available\b/.test(normalizedText);
    return mentionsStructuredOutput && mentionsUnsupportedBehavior;
}

function isModelNotFoundText(normalizedText: string): boolean {
    return /models\/.+\bis not found\b/.test(normalizedText)
        || ((/\bmodel\b|models\//.test(normalizedText))
            && (/\bnot found\b|\bno such model\b|\bdoes not exist\b|\bcould not find\b/.test(normalizedText)));
}

function isInvalidModelText(normalizedText: string): boolean {
    return /\binvalid model\b|\bunknown model\b/.test(normalizedText)
        || ((/\bmodel\b|models\//.test(normalizedText))
            && /\binvalid\b|\bunknown\b|\bmalformed\b/.test(normalizedText));
}

function classifyHttpErrorKind(status: number, rawText: string): AIServiceErrorKind {
    const normalizedText = normalizeText(rawText);

    if (status === 400) {
        if (isStructuredOutputCompatibilityText(normalizedText)) {
            return 'http_400_unsupported_feature';
        }

        if (isInvalidModelText(normalizedText)) {
            return 'http_400_invalid_model';
        }
    }

    if (status === 404 && isModelNotFoundText(normalizedText)) {
        return 'http_400_model_not_found';
    }

    if (status === 401) {
        return 'http_401';
    }

    if (status === 403) {
        return 'http_403';
    }

    if (status >= 500) {
        return 'http_5xx';
    }

    return 'http_other';
}

export function createAIServiceHttpError(
    status: number,
    responseText: string,
    targetUrl?: string,
): AIServiceRequestError {
    let kind: AIServiceErrorKind = 'http_other';

    if (status === 400 || status === 404) {
        kind = classifyHttpErrorKind(status, responseText);
    } else if (status === 401) {
        kind = 'http_401';
    } else if (status === 403) {
        kind = 'http_403';
    } else if (status >= 500) {
        kind = 'http_5xx';
    }

    return new AIServiceRequestError(`HTTP ${status}: ${responseText}`, {
        kind,
        status,
        responseText,
        targetUrl,
    });
}

export function classifyAIServiceError(
    error: unknown,
    metadata: Pick<AIServiceErrorOptions, 'targetUrl'> = {},
): AIServiceRequestError {
    if (error instanceof AIServiceRequestError) {
        return error;
    }

    const message = extractErrorMessage(error);
    const normalizedMessage = normalizeText(message);
    const status = extractStatusCode(error);
    const responseText = extractResponseText(error) || message;

    if (status !== undefined) {
        return new AIServiceRequestError(message || `HTTP ${status}`, {
            kind: classifyHttpErrorKind(status, `${message}\n${responseText}`),
            status,
            responseText,
            targetUrl: metadata.targetUrl,
            cause: error,
        });
    }

    if (isAbortError(error) || normalizedMessage.includes('abort')) {
        return new AIServiceRequestError(message || 'Request timed out', {
            kind: 'timeout',
            targetUrl: metadata.targetUrl,
            cause: error,
        });
    }

    if (/\b(certificate|cert|ssl|tls)\b/.test(normalizedMessage)) {
        return new AIServiceRequestError(message || 'TLS request failed', {
            kind: 'tls',
            targetUrl: metadata.targetUrl,
            cause: error,
        });
    }

    if (/\bcors\b|access-control-allow-origin|preflight/.test(normalizedMessage)) {
        return new AIServiceRequestError(message || 'CORS request failed', {
            kind: 'cors',
            targetUrl: metadata.targetUrl,
            cause: error,
        });
    }

    if (
        error instanceof TypeError
        || normalizedMessage.includes('failed to fetch')
        || normalizedMessage.includes('networkerror')
        || normalizedMessage.includes('load failed')
    ) {
        return new AIServiceRequestError(message || 'Network request failed', {
            kind: 'network',
            targetUrl: metadata.targetUrl,
            cause: error,
        });
    }

    return new AIServiceRequestError(message || 'Unknown request error', {
        kind: 'unknown',
        targetUrl: metadata.targetUrl,
        cause: error,
    });
}

export function shouldRetryWithoutStructuredOutput(error: AIServiceRequestError): boolean {
    if (error.kind === 'http_400_unsupported_feature') {
        return true;
    }

    if (error.kind !== 'unknown' && error.kind !== 'http_other') {
        return false;
    }

    const normalizedText = normalizeText(`${error.message || ''}\n${error.responseText || ''}`);
    return isStructuredOutputCompatibilityText(normalizedText);
}

export const shouldRetryGeminiWithoutStructuredOutput = shouldRetryWithoutStructuredOutput;

export function getAIServiceToastMessage(
    error: AIServiceRequestError,
    toastMessages: AIServiceToastMessages,
): string {
    if (error.kind === 'http_400_invalid_model') {
        return toastMessages.aiServiceInvalidModel || toastMessages.aiServiceFailed || '';
    }

    if (error.kind === 'http_400_model_not_found') {
        return toastMessages.aiServiceModelNotFound || toastMessages.aiServiceFailed || '';
    }

    if (error.kind === 'http_400_unsupported_feature') {
        return toastMessages.aiServiceStructuredOutputUnsupported || toastMessages.aiServiceFailed || '';
    }

    if (error.kind === 'http_401') {
        return toastMessages.aiServiceAuthFailed || toastMessages.aiServiceFailed || '';
    }

    if (error.kind === 'http_403') {
        return toastMessages.aiServiceForbidden || toastMessages.aiServiceFailed || '';
    }

    if (error.kind === 'http_5xx') {
        return toastMessages.aiServiceServerError || toastMessages.aiServiceFailed || '';
    }

    if (error.kind === 'tls') {
        return toastMessages.aiServiceTlsFailed || toastMessages.aiServiceFailed || '';
    }

    if (error.kind === 'cors') {
        return toastMessages.aiServiceCorsFailed || toastMessages.aiServiceFailed || '';
    }

    if (error.kind === 'timeout') {
        return toastMessages.aiServiceTimeout || toastMessages.aiServiceFailed || '';
    }

    if (error.kind === 'network') {
        return toastMessages.aiServiceNetworkFailed || toastMessages.aiServiceFailed || '';
    }

    return toastMessages.aiServiceFailed || '';
}

export type AIProvider = 'gemini' | 'openai' | 'deepseek';

export interface UserConfig {
    aiProvider: AIProvider;
    apiKey: string;
    apiBaseUrl: string;
    aiModel: string,
    autoSkip: boolean,
    ignoreVideoLessThan5Minutes: boolean,
    ignoreVideoMoreThanMinutes: number,
    usingBrowserAIModel: boolean,
    upWhitelistIds: string[]
}

export type UserConfigInput = Partial<UserConfig> & {
    ignoreVideoMoreThan30Minutes?: unknown;
};

export interface AiModelHint {
    tone: 'warning' | 'description';
    messageKey: 'aiProviderModelMismatchHint' | 'geminiOfficialModelIdHint';
    substitutions?: string[];
}

export const MODEL_OPTIONS: Record<AIProvider, string[]> = {
    gemini: [
        'gemma-4-31b-it',
        'gemma-4-26b-a4b-it',
        'gemini-3.0-flash',
        'gemini-2.5-pro',
        'gemini-2.5-flash',
    ],
    openai: [
        'gpt-5.6-luna',
        'gpt-5.4',
        'gpt-5-mini',
        'gpt-4o-mini',
        'gpt-4o',
        'gpt-4.1-mini',
    ],
    deepseek: [
        'deepseek-chat',
        'deepseek-reasoner',
    ],
};

export const DEFAULT_AI_MODEL: Record<AIProvider, string> = {
    gemini: 'gemini-2.5-flash',
    openai: 'gpt-5.6-luna',
    deepseek: 'deepseek-chat',
};

export const DEFAULT_CONFIG: UserConfig = {
    aiProvider: 'openai',
    apiKey: '',
    apiBaseUrl: '',
    aiModel: DEFAULT_AI_MODEL.openai,
    autoSkip: true,
    ignoreVideoLessThan5Minutes: true,
    ignoreVideoMoreThanMinutes: 0,
    usingBrowserAIModel: false,
    upWhitelistIds: [],
}

export let config: UserConfig = DEFAULT_CONFIG;

export function normalizeAiProvider(inputValue?: string): AIProvider {
    if (inputValue === 'openai' || inputValue === 'deepseek') {
        return inputValue;
    }

    return 'gemini';
}

export function normalizeApiBaseUrl(inputValue?: string): string {
    return (typeof inputValue === 'string' ? inputValue : '').trim().replace(/\/+$/, '');
}

export function normalizeUpWhitelistIds(inputValue: unknown): string[] {
    if (!Array.isArray(inputValue)) {
        return [];
    }

    return Array.from(new Set(
        inputValue
            .map((value) => String(value).trim())
            .filter((value) => /^\d+$/.test(value)),
    ));
}

export function normalizeIgnoreVideoMoreThanMinutes(
    inputValue: unknown,
    legacyIgnoreVideoMoreThan30Minutes?: unknown,
): number {
    if (inputValue !== undefined && inputValue !== null && inputValue !== '') {
        const minutes = Number(inputValue);
        return Number.isFinite(minutes) && minutes > 0 ? Math.floor(minutes) : 0;
    }

    return legacyIgnoreVideoMoreThan30Minutes === true ? 30 : 0;
}

export function isOpenAIFullEndpointUrl(inputValue?: string): boolean {
    const normalizedValue = normalizeApiBaseUrl(inputValue);
    if (!normalizedValue) {
        return false;
    }

    try {
        const targetUrl = new URL(normalizedValue);
        const normalizedPath = targetUrl.pathname.replace(/\/+$/, '');
        return normalizedPath.endsWith('/responses') || normalizedPath.endsWith('/chat/completions');
    } catch {
        return false;
    }
}

export function isMixedContentApiBaseUrl(
    inputValue?: string,
    pageProtocol: string = 'https:',
): boolean {
    const normalizedValue = normalizeApiBaseUrl(inputValue);
    if (!normalizedValue) {
        return false;
    }

    try {
        const targetUrl = new URL(normalizedValue);
        return pageProtocol === 'https:' && targetUrl.protocol === 'http:';
    } catch {
        return false;
    }
}

export function getEffectiveApiBaseUrl(aiProvider: AIProvider, inputValue?: string): string {
    const normalizedValue = normalizeApiBaseUrl(inputValue);
    if (normalizedValue) {
        return normalizedValue;
    }

    if (aiProvider === 'openai') {
        return 'https://api.openai.com/v1';
    }

    if (aiProvider === 'deepseek') {
        return 'https://api.deepseek.com/v1';
    }

    return '';
}

export function getModelOptionsByProvider(aiProvider: AIProvider): string[] {
    return MODEL_OPTIONS[aiProvider];
}

export function getDefaultAiModelForProvider(aiProvider: AIProvider): string {
    return DEFAULT_AI_MODEL[aiProvider];
}

export function getAiModelHint(aiProvider: AIProvider, inputValue?: string): AiModelHint | null {
    const normalizedValue = (inputValue || '').trim();
    const normalizedLowerValue = normalizedValue.toLowerCase();

    if (!normalizedLowerValue) {
        return null;
    }

    if (aiProvider === 'gemini') {
        if (
            normalizedLowerValue.startsWith('gpt-')
            || normalizedLowerValue.startsWith('deepseek-')
            || /^o\d/.test(normalizedLowerValue)
        ) {
            return {
                tone: 'warning',
                messageKey: 'aiProviderModelMismatchHint',
            };
        }

        if (/\bgemma[\s-]*4[\s-]*31b\b/.test(normalizedLowerValue) && normalizedLowerValue !== 'gemma-4-31b-it') {
            return {
                tone: 'description',
                messageKey: 'geminiOfficialModelIdHint',
                substitutions: ['gemma-4-31b-it'],
            };
        }

        if (/\bgemma[\s-]*4[\s-]*26b[\s-]*a4b\b/.test(normalizedLowerValue) && normalizedLowerValue !== 'gemma-4-26b-a4b-it') {
            return {
                tone: 'description',
                messageKey: 'geminiOfficialModelIdHint',
                substitutions: ['gemma-4-26b-a4b-it'],
            };
        }
    }

    if (
        aiProvider === 'openai'
        && (
            normalizedLowerValue.startsWith('gemini-')
            || normalizedLowerValue.startsWith('gemma-')
            || normalizedLowerValue.startsWith('deepseek-')
        )
    ) {
        return {
            tone: 'warning',
            messageKey: 'aiProviderModelMismatchHint',
        };
    }

    if (
        aiProvider === 'deepseek'
        && (
            normalizedLowerValue.startsWith('gemini-')
            || normalizedLowerValue.startsWith('gemma-')
            || normalizedLowerValue.startsWith('gpt-')
            || /^o\d/.test(normalizedLowerValue)
        )
    ) {
        return {
            tone: 'warning',
            messageKey: 'aiProviderModelMismatchHint',
        };
    }

    return null;
}

export function buildOpenAIResponsesUrl(inputValue: string): string {
    return `${normalizeApiBaseUrl(inputValue)}/responses`;
}

export function buildOpenAIChatCompletionsUrl(inputValue: string): string {
    return `${normalizeApiBaseUrl(inputValue)}/chat/completions`;
}

export function isValidApiBaseUrl(inputValue?: string, aiProvider?: AIProvider): boolean {
    const normalizedValue = normalizeApiBaseUrl(inputValue);
    if (!normalizedValue) {
        return true;
    }

    try {
        const targetUrl = new URL(normalizedValue);
        const isValidProtocol = targetUrl.protocol === 'http:' || targetUrl.protocol === 'https:';
        if (!isValidProtocol) {
            return false;
        }

        if ((aiProvider === 'openai' || aiProvider === 'deepseek') && isOpenAIFullEndpointUrl(normalizedValue)) {
            return false;
        }

        return true;
    } catch {
        return false;
    }
}

export function normalizeUserConfig(inputUserConfig?: UserConfigInput): UserConfig {
    const { ignoreVideoMoreThan30Minutes, ...currentConfig } = inputUserConfig || {};
    const mergedConfig = {
        ...DEFAULT_CONFIG,
        ...currentConfig,
    };
    const aiProvider = normalizeAiProvider(mergedConfig.aiProvider);
    const normalizedAiModel = typeof mergedConfig.aiModel === 'string' ? mergedConfig.aiModel.trim() : '';

    return {
        ...mergedConfig,
        aiProvider,
        apiKey: typeof mergedConfig.apiKey === 'string' ? mergedConfig.apiKey.trim() : '',
        apiBaseUrl: normalizeApiBaseUrl(mergedConfig.apiBaseUrl),
        aiModel: normalizedAiModel || getDefaultAiModelForProvider(aiProvider),
        autoSkip: typeof mergedConfig.autoSkip === 'boolean' ? mergedConfig.autoSkip : DEFAULT_CONFIG.autoSkip,
        ignoreVideoLessThan5Minutes: typeof mergedConfig.ignoreVideoLessThan5Minutes === 'boolean'
            ? mergedConfig.ignoreVideoLessThan5Minutes
            : DEFAULT_CONFIG.ignoreVideoLessThan5Minutes,
        ignoreVideoMoreThanMinutes: normalizeIgnoreVideoMoreThanMinutes(
            currentConfig.ignoreVideoMoreThanMinutes,
            ignoreVideoMoreThan30Minutes,
        ),
        usingBrowserAIModel: typeof mergedConfig.usingBrowserAIModel === 'boolean'
            ? mergedConfig.usingBrowserAIModel
            : DEFAULT_CONFIG.usingBrowserAIModel,
        upWhitelistIds: normalizeUpWhitelistIds(mergedConfig.upWhitelistIds),
    };
}

export function initializeConfig(inputUserConfig: UserConfig) {
    config = normalizeUserConfig(inputUserConfig);
}

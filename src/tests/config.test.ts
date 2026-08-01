import { describe, expect, it } from 'vitest';
import {
  buildOpenAIChatCompletionsUrl,
  buildOpenAIResponsesUrl,
  DEFAULT_CONFIG,
  getAiModelHint,
  getDefaultAiModelForProvider,
  getEffectiveApiBaseUrl,
  getModelOptionsByProvider,
  isMixedContentApiBaseUrl,
  isOpenAIFullEndpointUrl,
  isValidApiBaseUrl,
  normalizeApiBaseUrl,
  normalizeIgnoreVideoMoreThanMinutes,
  normalizeUpWhitelistIds,
  normalizeUserConfig
} from '../config';

describe('config utils', () => {
  it('should normalize custom api base url by trimming spaces and trailing slashes', () => {
    expect(normalizeApiBaseUrl(' https://example.com/custom/// ')).toBe('https://example.com/custom');
    expect(normalizeApiBaseUrl(' https://proxy.example.com/v1/ ')).toBe('https://proxy.example.com/v1');
  });

  it('should accept empty api base url and http/https urls only', () => {
    expect(isValidApiBaseUrl('')).toBe(true);
    expect(isValidApiBaseUrl('https://example.com')).toBe(true);
    expect(isValidApiBaseUrl('http://localhost:3000/v1')).toBe(true);
    expect(isValidApiBaseUrl('ftp://example.com')).toBe(false);
    expect(isValidApiBaseUrl('example.com')).toBe(false);
  });

  it('should reject full endpoint path for openai base url', () => {
    expect(isOpenAIFullEndpointUrl('https://example.com/v1/chat/completions')).toBe(true);
    expect(isOpenAIFullEndpointUrl('https://example.com/v1/responses')).toBe(true);
    expect(isValidApiBaseUrl('https://example.com/v1/chat/completions', 'openai')).toBe(false);
    expect(isValidApiBaseUrl('https://example.com/v1/responses', 'openai')).toBe(false);
    expect(isValidApiBaseUrl('https://example.com/v1/chat/completions', 'deepseek')).toBe(false);
    expect(isValidApiBaseUrl('https://example.com/v1/responses', 'deepseek')).toBe(false);
    expect(isValidApiBaseUrl('https://example.com/v1/chat/completions', 'gemini')).toBe(true);
  });

  it('should detect mixed content api base urls on https pages', () => {
    expect(isMixedContentApiBaseUrl('http://10.20.20.101:40001/v1', 'https:')).toBe(true);
    expect(isMixedContentApiBaseUrl('https://10.20.20.101:40001/v1', 'https:')).toBe(false);
    expect(isMixedContentApiBaseUrl('http://10.20.20.101:40001/v1', 'http:')).toBe(false);
  });

  it('should merge partial config with defaults and normalize fields', () => {
    const normalizedConfig = normalizeUserConfig({
      aiProvider: 'openai',
      apiKey: ' test-key ',
      apiBaseUrl: ' https://example.com/gemini/ ',
      aiModel: ' custom-model ',
    });

    expect(normalizedConfig).toEqual({
      ...DEFAULT_CONFIG,
      aiProvider: 'openai',
      apiKey: 'test-key',
      apiBaseUrl: 'https://example.com/gemini',
      aiModel: 'custom-model',
    });
  });

  it('should fallback to provider default model when ai model is empty', () => {
    const normalizedConfig = normalizeUserConfig({
      aiProvider: 'openai',
      aiModel: '   ',
    });

    expect(normalizedConfig.aiModel).toBe(getDefaultAiModelForProvider('openai'));
  });

  it('should use official openai endpoint when api base url is empty', () => {
    expect(getEffectiveApiBaseUrl('openai', '')).toBe('https://api.openai.com/v1');
    expect(getEffectiveApiBaseUrl('deepseek', '')).toBe('https://api.deepseek.com/v1');
    expect(getEffectiveApiBaseUrl('gemini', '')).toBe('');
  });

  it('should build responses url from openai base urls', () => {
    expect(buildOpenAIResponsesUrl('http://127.0.0.1:8000/v1')).toBe('http://127.0.0.1:8000/v1/responses');
    expect(buildOpenAIResponsesUrl('https://example.com/v1')).toBe('https://example.com/v1/responses');
    expect(buildOpenAIResponsesUrl('https://your-proxy.example.com/v1')).not.toBe('https://api.openai.com/v1/responses');
  });

  it('should build chat completions url from deepseek-compatible base urls', () => {
    expect(buildOpenAIChatCompletionsUrl('https://api.deepseek.com/v1')).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(buildOpenAIChatCompletionsUrl('https://your-proxy.example.com/v1/')).toBe('https://your-proxy.example.com/v1/chat/completions');
  });

  it('should include official gemma 4 model options for gemini provider', () => {
    expect(getModelOptionsByProvider('gemini')).toContain('gemma-4-31b-it');
    expect(getModelOptionsByProvider('gemini')).toContain('gemma-4-26b-a4b-it');
  });

  it('should suggest the official gemma 4 model id without mutating the input value', () => {
    expect(getAiModelHint('gemini', 'Gemma 4 31B')).toEqual({
      tone: 'description',
      messageKey: 'geminiOfficialModelIdHint',
      substitutions: ['gemma-4-31b-it'],
    });

    const normalizedConfig = normalizeUserConfig({
      aiProvider: 'gemini',
      aiModel: 'Gemma 4 31B',
    });

    expect(normalizedConfig.aiModel).toBe('Gemma 4 31B');
  });

  it('should warn when provider and model prefix look mismatched', () => {
    expect(getAiModelHint('gemini', 'gpt-5.4')).toEqual({
      tone: 'warning',
      messageKey: 'aiProviderModelMismatchHint',
    });
    expect(getAiModelHint('openai', 'gemma-4-31b-it')).toEqual({
      tone: 'warning',
      messageKey: 'aiProviderModelMismatchHint',
    });
    expect(getAiModelHint('deepseek', 'gpt-5.4')).toEqual({
      tone: 'warning',
      messageKey: 'aiProviderModelMismatchHint',
    });
  });

  it('should keep unknown custom model names without forcing a hint', () => {
    expect(getAiModelHint('gemini', 'my-company-model')).toBeNull();
    expect(normalizeUserConfig({
      aiProvider: 'gemini',
      aiModel: 'my-company-model',
    }).aiModel).toBe('my-company-model');
  });

  it('should keep only unique numeric UP ids in the whitelist', () => {
    expect(normalizeUpWhitelistIds([' 383543076 ', '383543076', 'invalid', 12345])).toEqual([
      '383543076',
      '12345',
    ]);
    expect(normalizeUserConfig({
      upWhitelistIds: [' 383543076 ', 'invalid', '383543076'],
    }).upWhitelistIds).toEqual(['383543076']);
  });

  it('should default to GPT with the gpt-5.6-luna model', () => {
    expect(DEFAULT_CONFIG.aiProvider).toBe('openai');
    expect(DEFAULT_CONFIG.aiModel).toBe('gpt-5.6-luna');
  });

  it('should support DeepSeek with its default model', () => {
    expect(getModelOptionsByProvider('deepseek')).toEqual(['deepseek-chat', 'deepseek-reasoner']);
    expect(normalizeUserConfig({
      aiProvider: 'deepseek',
      aiModel: ' ',
    })).toMatchObject({
      aiProvider: 'deepseek',
      aiModel: 'deepseek-chat',
    });
  });

  it('should normalize the configurable maximum video duration and migrate the old flag', () => {
    expect(DEFAULT_CONFIG.ignoreVideoMoreThanMinutes).toBe(0);
    expect(normalizeIgnoreVideoMoreThanMinutes('45.8')).toBe(45);
    expect(normalizeIgnoreVideoMoreThanMinutes(-1)).toBe(0);
    expect(normalizeUserConfig({
      ignoreVideoMoreThanMinutes: 60,
    }).ignoreVideoMoreThanMinutes).toBe(60);
    expect(normalizeUserConfig({
      ignoreVideoMoreThan30Minutes: true,
    }).ignoreVideoMoreThanMinutes).toBe(30);
    expect(normalizeUserConfig({
      ignoreVideoMoreThan30Minutes: false,
    }).ignoreVideoMoreThanMinutes).toBe(0);
  });
});

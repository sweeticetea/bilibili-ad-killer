import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractChatCompletionsResponseText,
  identifyAdTimeRangeByDeepSeekAIWithDiagnostics,
} from '../ai';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('DeepSeek Chat Completions API', () => {
  it('should extract content from a chat completions response', () => {
    expect(extractChatCompletionsResponseText({
      choices: [{
        message: {
          content: '{"startTime": 12.5, "endTime": 18.25}',
        },
      }],
    })).toBe('{"startTime": 12.5, "endTime": 18.25}');
  });

  it('should call the chat completions endpoint with JSON mode', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        choices: [{
          message: {
            content: '{"startTime":12.5,"endTime":18.25}',
          },
        }],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await identifyAdTimeRangeByDeepSeekAIWithDiagnostics({
      openAIClient: {
        apiKey: 'deepseek-test-key',
        apiBaseUrl: 'https://api.deepseek.com/v1',
      },
      aiModel: 'deepseek-chat',
      subStr: '[0-1]:hello',
    });

    expect(result).toEqual({
      adTimeRange: {
        startTime: 12.5,
        endTime: 18.25,
      },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.deepseek.com/v1/chat/completions');

    const requestOptions = fetchMock.mock.calls[0][1] as RequestInit;
    expect(requestOptions.headers).toMatchObject({
      Authorization: 'Bearer deepseek-test-key',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(String(requestOptions.body))).toMatchObject({
      model: 'deepseek-chat',
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system' },
        { role: 'user' },
      ],
    });
  });
});

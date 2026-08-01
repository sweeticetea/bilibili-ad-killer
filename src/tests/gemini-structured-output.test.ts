import { describe, expect, it, vi } from 'vitest';
import { GoogleGenAI } from '@google/genai';
import {
  geminiStructuredResponseSchema,
  identifyAdTimeRangeByGeminiAIWithDiagnostics,
} from '../ai';

function createGeminiClientMock() {
  return {
    models: {
      generateContent: vi.fn(),
    },
  } as unknown as GoogleGenAI;
}

describe('Gemini structured output compatibility', () => {
  it('should use valid JSON Schema and allow null at the root', async () => {
    const geminiClient = createGeminiClientMock();
    const generateContentMock = geminiClient.models.generateContent as unknown as ReturnType<typeof vi.fn>;
    generateContentMock.mockResolvedValue({ text: 'null' });

    const result = await identifyAdTimeRangeByGeminiAIWithDiagnostics({
      geminiClient,
      aiModel: 'gemma-4-31b-it',
      subStr: '[0-1]:hello',
    });

    expect(result.adTimeRange).toBeNull();
    expect(geminiStructuredResponseSchema).toEqual({
      oneOf: [
        {
          type: 'object',
          properties: {
            startTime: { type: 'number' },
            endTime: { type: 'number' },
          },
          required: ['startTime', 'endTime'],
          additionalProperties: false,
        },
        { type: 'null' },
      ],
    });
    expect(generateContentMock).toHaveBeenCalledTimes(1);
    expect(generateContentMock.mock.calls[0][0]).toMatchObject({
      model: 'gemma-4-31b-it',
      config: {
        responseMimeType: 'application/json',
        responseJsonSchema: geminiStructuredResponseSchema,
      },
    });
  });

  it('should fallback to plain prompt when structured output is unsupported', async () => {
    const geminiClient = createGeminiClientMock();
    const generateContentMock = geminiClient.models.generateContent as unknown as ReturnType<typeof vi.fn>;
    generateContentMock
      .mockRejectedValueOnce({
        status: 400,
        message: 'responseJsonSchema is not supported for this model',
      })
      .mockResolvedValueOnce({
        text: '{"startTime":12.5,"endTime":18.25}',
      });

    const result = await identifyAdTimeRangeByGeminiAIWithDiagnostics({
      geminiClient,
      aiModel: 'gemma-4-31b-it',
      subStr: '[0-1]:hello',
    });

    expect(generateContentMock).toHaveBeenCalledTimes(2);
    expect(generateContentMock.mock.calls[0][0].config.responseJsonSchema).toEqual(geminiStructuredResponseSchema);
    expect(generateContentMock.mock.calls[1][0].config.responseJsonSchema).toBeUndefined();
    expect(generateContentMock.mock.calls[1][0].config.responseMimeType).toBeUndefined();
    expect(result).toEqual({
      adTimeRange: {
        startTime: 12.5,
        endTime: 18.25,
      },
    });
  });

  it('should parse null after falling back to plain prompt mode', async () => {
    const geminiClient = createGeminiClientMock();
    const generateContentMock = geminiClient.models.generateContent as unknown as ReturnType<typeof vi.fn>;
    generateContentMock
      .mockRejectedValueOnce({
        status: 400,
        message: 'responseMimeType application/json is not supported for this model',
      })
      .mockResolvedValueOnce({
        text: 'null',
      });

    const result = await identifyAdTimeRangeByGeminiAIWithDiagnostics({
      geminiClient,
      aiModel: 'gemma-4-31b-it',
      subStr: '[0-1]:hello',
    });

    expect(result.adTimeRange).toBeNull();
    expect(result.error).toBeUndefined();
  });
});

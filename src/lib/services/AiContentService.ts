import { Product } from '../types';
import { logAutomationEvent } from './AutomationStoreService';

export interface AiProviderStatus {
  configured: boolean;
  provider: 'openai' | 'gemini' | 'none';
  model: string;
}

export function getAiProviderStatus(): AiProviderStatus {
  if (process.env.OPENAI_API_KEY) {
    return {
      configured: true,
      provider: 'openai',
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    };
  }
  if (process.env.GEMINI_API_KEY) {
    return {
      configured: true,
      provider: 'gemini',
      model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    };
  }
  return {
    configured: false,
    provider: 'none',
    model: '',
  };
}

async function callConfiguredLlm(prompt: string, maxTokens = 260): Promise<string> {
  const status = getAiProviderStatus();
  if (!status.configured) {
    throw new Error('No AI API key configured.');
  }

  let lastError: Error | null = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      if (status.provider === 'openai') {
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
          },
          body: JSON.stringify({
            model: status.model,
            temperature: 0.4,
            max_tokens: maxTokens,
            messages: [
              {
                role: 'system',
                content:
                  'You write concise, tasteful editorial copy for HOMELY, a curated Indian home living discovery website. Never invent prices, ratings, dimensions, materials, warranties, or commission claims not present in the provided input.',
              },
              { role: 'user', content: prompt },
            ],
          }),
        });

        if (res.status === 429 || res.status >= 500) {
          throw new Error(`OpenAI temporary error (${res.status})`);
        }
        if (!res.ok) {
          const text = await res.text();
          throw new Error(`OpenAI error (${res.status}): ${text.slice(0, 200)}`);
        }
        const json = await res.json();
        const content = json?.choices?.[0]?.message?.content?.trim();
        if (!content) throw new Error('Empty OpenAI response.');
        return content;
      }

      if (status.provider === 'gemini') {
        const apiKey = process.env.GEMINI_API_KEY!;
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          status.model
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.4,
              maxOutputTokens: maxTokens,
            },
          }),
        });

        if (res.status === 429 || res.status >= 500) {
          throw new Error(`Gemini temporary error (${res.status})`);
        }
        if (!res.ok) {
          const text = await res.text();
          throw new Error(`Gemini error (${res.status}): ${text.slice(0, 200)}`);
        }
        const json = await res.json();
        const content = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (!content) throw new Error('Empty Gemini response.');
        return content;
      }
    } catch (err: any) {
      lastError = err;
      const transient = /429|5\d\d|temporary|network|fetch/i.test(err?.message || '');
      if (!transient || attempt === 2) break;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }

  throw lastError || new Error('AI request failed.');
}

export class AiContentService {
  /**
   * Generates an original product description strictly from verified attributes.
   * Never fabricates missing prices, specs, ratings, or product details.
   */
  public static async generateOriginalDescription(product: Partial<Product>): Promise<{
    generated: boolean;
    description: string;
    reason?: string;
  }> {
    const status = getAiProviderStatus();
    if (!status.configured) {
      return {
        generated: false,
        description: product.description || '',
        reason: 'AI provider not configured (set OPENAI_API_KEY or GEMINI_API_KEY).',
      };
    }

    if (!product.name || !product.name.trim()) {
      return {
        generated: false,
        description: product.description || '',
        reason: 'Product name is required before generating an original description.',
      };
    }

    const prompt = [
      'Write an original, natural 2-3 sentence product description for HOMELY.',
      'Strictly use ONLY the verified details below. Do not invent prices, ratings, dimensions, materials, warranties, or claims.',
      `Product Title: ${product.name}`,
      product.category_name ? `Category: ${product.category_name}` : '',
      product.description ? `Source Notes: ${product.description}` : '',
      product.best_for ? `Use Context: ${product.best_for}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const generatedText = await callConfiguredLlm(prompt, 220);
      await logAutomationEvent({
        event_type: 'ai_content',
        source: 'ai',
        status: 'success',
        message: `Generated original product description for "${product.name}" using ${status.provider}.`,
        entity_type: 'product',
        entity_id: product.id || null,
      });
      return { generated: true, description: generatedText };
    } catch (err: any) {
      await logAutomationEvent({
        event_type: 'ai_content',
        source: 'ai',
        status: 'error',
        message: `AI description generation failed for "${product.name}": ${err?.message}`,
        entity_type: 'product',
        entity_id: product.id || null,
      });
      return {
        generated: false,
        description: product.description || '',
        reason: err?.message || 'AI generation failed.',
      };
    }
  }

  /**
   * Generates Pinterest Pin title (<= 100 chars) and description (<= 500 chars) from verified product data.
   */
  public static async generatePinterestPinCopy(product: Product): Promise<{
    title: string;
    description: string;
    usedAi: boolean;
  }> {
    const safeTitle = (product.name || `HOMELY Find (${product.asin || product.id})`).trim();
    const categoryName = product.category_name || 'Home Living';
    const status = getAiProviderStatus();

    if (status.configured && product.name) {
      try {
        const prompt = [
          'Generate JSON ONLY with keys "title" (max 95 chars) and "description" (max 450 chars, include 3-5 relevant hashtags like #IndianHome #HomeDecor #HOMELY).',
          'Never invent prices, ratings, or specifications not provided below.',
          `Product Name: ${safeTitle}`,
          `Category: ${categoryName}`,
          product.description ? `Description: ${product.description}` : '',
          product.best_for ? `Best For: ${product.best_for}` : '',
        ]
          .filter(Boolean)
          .join('\n');

        const raw = await callConfiguredLlm(prompt, 240);
        const cleanedJson = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        const parsed = JSON.parse(cleanedJson);
        if (parsed?.title && parsed?.description) {
          return {
            title: String(parsed.title).slice(0, 100),
            description: String(parsed.description).slice(0, 500),
            usedAi: true,
          };
        }
      } catch {
        // Fallback cleanly to deterministic copy using verified fields only
      }
    }

    const title = safeTitle.slice(0, 100);
    const bodyParts = [
      product.description ? product.description.trim() : `${safeTitle} curated for ${categoryName}.`,
      `Discover thoughtful everyday living finds on HOMELY.`,
      `#${categoryName.replace(/[^a-zA-Z0-9]/g, '')} #IndianHome #HomeDecor #HOMELY`,
    ];

    return {
      title,
      description: bodyParts.join(' ').slice(0, 500),
      usedAi: false,
    };
  }
}

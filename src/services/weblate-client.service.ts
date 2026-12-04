import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient } from '../client/client/client';
import type { Client } from '../client/client/types';

const NOT_JSON =
  'Weblate did not answer with JSON data (HTTP 200). Check WEBLATE_API_URL.';

/**
 * The single place that decides whether Weblate answered; every operation used
 * here answers 200 with JSON. A wrong base URL gets Weblate's web page instead,
 * which must not read as an empty result. A body that is rejected is not read,
 * and the messages repeat nothing the server sent, which could reflect the
 * token.
 */
const fetchWeblate: typeof fetch = async (input) => {
  // On a cross-origin redirect fetch drops the token, so Weblate would answer
  // as to an anonymous user; older Node versions send it to the other host.
  const response = await fetch(input, { redirect: 'manual' });
  const { status, headers } = response;
  const reject = async (message: string): Promise<never> => {
    // A body that has already failed cannot be cancelled; the message stands.
    await response.body?.cancel().catch(() => undefined);
    throw new Error(message);
  };

  if (status !== 200) {
    let hint = '';
    if (status >= 300 && status < 400) {
      hint =
        ' Verify the address of your Weblate API and set WEBLATE_API_URL to it.';
    } else if ([401, 403, 404].includes(status)) {
      hint = ' Check WEBLATE_API_URL and WEBLATE_API_TOKEN.';
    }
    return reject(`Weblate API returned HTTP ${status}.${hint}`);
  }

  const mediaType = headers.get('Content-Type')?.split(';')[0].trim();
  // The generated client turns `Content-Length: 0` into an empty object.
  if (
    mediaType?.toLowerCase() !== 'application/json' ||
    headers.get('Content-Length') === '0'
  ) {
    return reject(NOT_JSON);
  }

  // The parser's own message quotes the body.
  const json = response.json.bind(response);
  response.json = () =>
    json().catch(() => {
      throw new Error(NOT_JSON);
    });
  return response;
};

@Injectable()
export class WeblateClientService {
  private readonly client: Client;

  constructor(private configService: ConfigService) {
    const apiUrl = this.configService.get<string>('WEBLATE_API_URL');
    const apiToken = this.configService.get<string>('WEBLATE_API_TOKEN');

    if (!apiUrl || !apiToken) {
      throw new Error(
        'WEBLATE_API_URL and WEBLATE_API_TOKEN must be configured',
      );
    }

    // Ensure the API URL ends with /api, with or without a trailing slash
    const trimmed = apiUrl.replace(/\/+$/, '');
    const baseUrl = trimmed.endsWith('/api') ? trimmed : trimmed + '/api';

    this.client = createClient({
      baseUrl,
      headers: {
        Authorization: `Token ${apiToken}`,
        'Content-Type': 'application/json',
      },
      fetch: fetchWeblate,
      // The media type is checked above; the client's detection is case-sensitive.
      parseAs: 'json',
    });
  }

  getClient(): Client {
    return this.client;
  }
}

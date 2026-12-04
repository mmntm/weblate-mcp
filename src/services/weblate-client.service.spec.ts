import { createServer, IncomingHttpHeaders, Server } from 'node:http';
import { AddressInfo, Socket } from 'node:net';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WeblateClientService } from './weblate-client.service';
import { WeblateChangesService } from './weblate/changes.service';
import { WeblateComponentsService } from './weblate/components.service';
import { WeblateLanguagesService } from './weblate/languages.service';
import { WeblateProjectsService } from './weblate/projects.service';
import { WeblateStatisticsService } from './weblate/statistics.service';
import { WeblateTranslationsService } from './weblate/translations.service';

type Reply = [status: number, headers: Record<string, string>, body?: string];

const json = (body: unknown, status = 200): Reply => [
  status,
  { 'Content-Type': 'application/json' },
  JSON.stringify(body),
];
const project = { slug: 'p', name: 'P' };
const page = { count: 1, results: [project] };

describe('Weblate client', () => {
  let server: Server;
  const sockets = new Set<Socket>();
  let origin: string;
  let reply: Reply;
  let ending: 'end' | 'stay open' | 'cut off';
  let requests: { method: string; url: string; headers: IncomingHttpHeaders }[];

  beforeAll(async () => {
    Logger.overrideLogger(false);
    server = createServer(({ method, url, headers }, res) => {
      requests.push({ method, url, headers });
      res.writeHead(reply[0], reply[1]);
      if (ending === 'end') return res.end(reply[2]);
      res.write(reply[2], () => ending === 'cut off' && res.destroy());
    });
    server.on('connection', (socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    const closed = new Promise((done) => server.close(done));
    sockets.forEach((socket) => socket.destroy());
    await closed;
  });
  beforeEach(() => {
    requests = [];
    ending = 'end';
    reply = json(page);
  });

  // A real ConfigService would prefer the developer's own environment variables.
  const client = (url = origin) =>
    new WeblateClientService({
      get: (key: string) =>
        ({ WEBLATE_API_URL: url, WEBLATE_API_TOKEN: 'secret' })[key],
    } as ConfigService);
  const get = (url?: string) =>
    client(url).getClient().get({ url: '/projects/' });

  it.each(['', '/', '/api', '/api/', '/api//', '/team', '/team/api/'])(
    'requests <base>/api/projects/ for the spelling %j',
    async (suffix) => {
      await expect(get(origin + suffix)).resolves.toMatchObject({ data: page });
      const prefix = suffix.startsWith('/team') ? '/team' : '';
      expect(requests.map((r) => r.url)).toEqual([`${prefix}/api/projects/`]);
      expect(requests[0].headers.authorization).toBe('Token secret');
    },
  );

  it('reads a JSON media type regardless of its case', async () => {
    // The generated client would take this spelling for a binary body.
    reply = [200, { 'Content-Type': 'application/JSON' }, JSON.stringify(page)];
    await expect(get()).resolves.toMatchObject({ data: page });
  });

  it.each<[string, Reply]>([
    ['web page', [200, { 'Content-Type': 'text/html' }, '<html></html>']],
    [
      'web page naming json in a parameter',
      [200, { 'Content-Type': 'text/html; profile=json' }, '<html></html>'],
    ],
    [
      'empty 200',
      [200, { 'Content-Type': 'application/json', 'Content-Length': '0' }],
    ],
  ])('rejects a success without JSON data: %s', async (_name, response) => {
    reply = response;
    await expect(get()).rejects.toThrow(/did not answer with JSON data/);
  });

  it('rejects a 204', async () => {
    reply = [204, {}];
    await expect(get()).rejects.toThrow(/HTTP 204/);
  });

  it.each(['Token secret is not valid', ''])(
    'repeats nothing from a body that is not the JSON it claims to be (%j)',
    async (body) => {
      reply = [200, { 'Content-Type': 'application/json' }, body];
      const error: Error = await get().catch((e) => e);
      expect(error.message).toBe(
        'Weblate did not answer with JSON data (HTTP 200). Check WEBLATE_API_URL.',
      );
    },
  );

  it('rejects a web page without waiting for its end', async () => {
    reply = [200, { 'Content-Type': 'text/html' }, '<html>'];
    ending = 'stay open';
    await expect(get()).rejects.toThrow(/did not answer with JSON data/);
  }, 2000);

  it('reports a JSON answer that is cut off like any answer that is not JSON', async () => {
    reply = [200, { 'Content-Type': 'application/json' }, '{"results":['];
    ending = 'cut off';
    await expect(get()).rejects.toThrow(/did not answer with JSON data/);
  });

  it('does not follow a redirect, which could drop or leak the token', async () => {
    reply = [301, { Location: `${origin}/elsewhere/` }];
    await expect(get()).rejects.toThrow(/HTTP 301/);
    expect(requests).toHaveLength(1);
  });

  it.each([
    [
      301,
      ' Verify the address of your Weblate API and set WEBLATE_API_URL to it.',
    ],
    [401, ' Check WEBLATE_API_URL and WEBLATE_API_TOKEN.'],
    [403, ' Check WEBLATE_API_URL and WEBLATE_API_TOKEN.'],
    [404, ' Check WEBLATE_API_URL and WEBLATE_API_TOKEN.'],
    [500, ''],
  ])(
    'rejects HTTP %i without repeating anything the server sent',
    async (status, hint) => {
      reply = json({ detail: 'Token secret rejected' }, status);
      const error: Error = await get().catch((e) => e);
      expect(error.message).toBe(`Weblate API returned HTTP ${status}.${hint}`);
    },
  );

  it('rejects a failed write', async () => {
    reply = json({ detail: 'no' }, 403);
    await expect(
      client().getClient().patch({ url: '/units/1/', body: {} }),
    ).rejects.toThrow(/HTTP 403/);
    expect(requests[0].method).toBe('PATCH');
  });

  it.each<[string, (c: WeblateClientService) => Promise<unknown>]>([
    ['projects', (c) => new WeblateProjectsService(c).listProjects()],
    ['recent changes', (c) => new WeblateChangesService(c).listRecentChanges()],
    [
      'project changes',
      (c) => new WeblateChangesService(c).getProjectChanges('p'),
    ],
    [
      'component changes',
      (c) => new WeblateChangesService(c).getComponentChanges('p', 'c'),
    ],
    [
      'changes by action',
      (c) => new WeblateChangesService(c).getChangesByAction([2 as never]),
    ],
    [
      'translation search',
      (c) => new WeblateTranslationsService(c).searchTranslations('p'),
    ],
    [
      'unit search',
      (c) =>
        new WeblateTranslationsService(c).searchUnitsWithQuery(
          'p',
          'c',
          'de',
          'q',
        ),
    ],
  ])(
    '%s: JSON without a result list is not an empty result',
    async (_n, call) => {
      reply = json({ error: 'unknown route' });
      await expect(call(client())).rejects.toThrow(/without a result list/);
    },
  );

  const components = (c: WeblateClientService) =>
    new WeblateComponentsService(c).listComponents('p');
  const languages = (c: WeblateClientService) =>
    new WeblateLanguagesService(c).listLanguages('p');

  it.each<[string, unknown, (c: WeblateClientService) => Promise<unknown>]>([
    ['components: an error object', { error: 'x' }, components],
    ['components: a bare array', [], components],
    ['languages: an error object', { error: 'x' }, languages],
    ['languages: a paginated list', { results: [] }, languages],
  ])('%s is not a list', async (_n, body, call) => {
    reply = json(body);
    await expect(call(client())).rejects.toThrow(/without a result list/);
  });

  it.each<[string, unknown, (c: WeblateClientService) => Promise<unknown>]>([
    ['components', page, components],
    ['languages', [project], languages],
  ])('%s: returns the rows Weblate sends', async (_n, body, call) => {
    reply = json(body);
    await expect(call(client())).resolves.toEqual([project]);
  });

  const projectChanges = (c: WeblateClientService) =>
    new WeblateChangesService(c).getProjectChanges('p');
  const componentChanges = (c: WeblateClientService) =>
    new WeblateChangesService(c).getComponentChanges('p', 'c');

  it.each([
    ['project changes', projectChanges, '/api/projects/p/changes/'],
    ['component changes', componentChanges, '/api/components/p/c/changes/'],
  ])(
    '%s: requires a results array and keeps the pagination data',
    async (_name, call, path) => {
      reply = json([]);
      await expect(call(client())).rejects.toThrow(/without a result list/);

      const rows = [{ id: 7 }];
      const links = { next: `${origin}/next`, previous: `${origin}/previous` };
      reply = json({ count: 3, results: rows, ...links });
      await expect(call(client())).resolves.toEqual({
        count: 3,
        results: rows,
        ...links,
      });
      expect(requests.map((r) => r.url)).toEqual([path, path]);
    },
  );

  const statistics = (c: WeblateClientService) =>
    new WeblateStatisticsService(
      c,
      new WeblateComponentsService(c),
      new WeblateLanguagesService(c),
    );

  it.each<[string, (c: WeblateClientService) => Promise<unknown>]>([
    ['project', (c) => new WeblateProjectsService(c).getProject('p')],
    ['project statistics', (c) => statistics(c).getProjectStatistics('p')],
    [
      'component statistics',
      (c) => statistics(c).getComponentStatistics('p', 'c'),
    ],
    [
      'translation statistics',
      (c) => statistics(c).getTranslationStatistics('p', 'c', 'de'),
    ],
    ['language statistics', (c) => statistics(c).getLanguageStatistics('de')],
    ['user statistics', (c) => statistics(c).getUserStatistics('u')],
    [
      'write',
      (c) => {
        const translations = new WeblateTranslationsService(c);
        jest
          .spyOn(translations, 'getTranslationByKey')
          .mockResolvedValue({ id: 1 } as never);
        return translations.writeTranslation('p', 'c', 'de', 'k', 'v');
      },
    ],
  ])('%s: an HTTP error reaches the caller', async (_name, call) => {
    reply = json({ detail: 'no' }, 404);
    await expect(call(client())).rejects.toThrow(/HTTP 404/);
  });

  it('still returns a genuinely empty list', async () => {
    reply = json({ count: 0, results: [] });
    await expect(
      new WeblateProjectsService(client()).listProjects(),
    ).resolves.toEqual([]);
  });
});

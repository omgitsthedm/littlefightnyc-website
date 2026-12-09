import test from 'node:test';
import assert from 'node:assert/strict';
import { PROVIDERS, TARGETS, main, requestPlan, runProvider } from './marketing-apis.mjs';

const now = new Date('2026-09-14T20:00:00Z');
const token = 'TEST_CREDENTIAL_DO_NOT_LOG';
const env = {
  LFNYC_GOOGLE_CLOUD_PROJECT: TARGETS.googleCloud,
  LFNYC_SEARCH_CONSOLE_ACCESS_TOKEN: token,
  LFNYC_GA4_ACCESS_TOKEN: token,
  LFNYC_GOOGLE_ADS_ACCESS_TOKEN: token,
  LFNYC_META_ACCESS_TOKEN: token,
};
const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const fixture = {
  'search-console': [
    { siteUrl: TARGETS.searchConsole, permissionLevel: 'siteOwner' },
    { sitemap: [{ path: 'https://littlefightnyc.com/sitemap.xml', errors: '0', warnings: '0' }] },
    { rows: [{ keys: ['2026-09-11'], clicks: 4, impressions: 100, ctr: 0.04, position: 9 }] },
  ],
  ga4: [
    { metricHeaders: [{ name: 'sessions' }, { name: 'totalUsers' }], rows: [{ metricValues: [{ value: '23' }, { value: '19' }] }], metadata: { timeZone: 'America/Phoenix' } },
    { metricHeaders: [{ name: 'eventCount' }], rows: [] },
  ],
  'google-ads': [
    { results: [{ customer: { id: TARGETS.googleAds, status: 'CANCELED' } }] },
    {},
    { results: [{ conversionAction: { id: TARGETS.conversion, primaryForGoal: false } }] },
  ],
  meta: [
    { id: `act_${TARGETS.meta}`, account_id: TARGETS.meta, account_status: 1 },
    { id: TARGETS.metaCampaign, account_id: TARGETS.meta, status: 'PAUSED', effective_status: 'PAUSED' },
    { data: [{ id: 'adset-1', account_id: TARGETS.meta, status: 'PAUSED', effective_status: 'PAUSED' }] },
    { data: ['ad-1', 'ad-2'].map((id) => ({ id, account_id: TARGETS.meta, status: 'PAUSED', effective_status: 'PAUSED' })) },
  ],
};
const responses = (bodies, calls = []) => async (url, options) => {
  calls.push({ url, options });
  return ok(bodies[calls.length - 1]);
};

test('default mode is an offline plan with no credentials', async () => {
  const result = await main([], env);
  assert.equal(result.mode, 'LOCAL_PLAN_ONLY');
  assert.equal(JSON.stringify(result).includes(token), false);
});

test('unknown operations and write-style arguments are rejected before requests', async () => {
  for (const args of [['--launch'], ['--live', 'billing'], ['--live', 'meta', '--budget=60']]) {
    await assert.rejects(main(args, env));
  }
});

test('every request uses a fixed official read endpoint with the intended account', () => {
  for (const provider of PROVIDERS) {
    for (const req of requestPlan(provider, now)) {
      const url = new URL(req.url);
      assert.equal(url.protocol, 'https:');
      assert.equal(url.searchParams.has('access_token'), false);
      assert.equal(/mutate|billing|payment|:enable|:create/i.test(req.url), false);
      if (req.method === 'POST') {
        assert.match(req.url, /\/searchAnalytics\/query$|:runReport$|\/googleAds:search$/);
      } else assert.equal(req.method, 'GET');
      if (provider === 'google-ads') assert.match(req.body.query, /^SELECT /);
    }
  }
});

test('reporting period is exactly 28 days and ends three days before the observation', () => {
  const body = requestPlan('search-console', now)[2].body;
  assert.equal(body.startDate, '2026-08-15');
  assert.equal(body.endDate, '2026-09-11');
  assert.equal(body.dataState, 'final');
});

test('missing tokens and protected Cloud projects produce no network activity', async () => {
  const neverFetch = () => { throw new Error('Network must not run'); };
  for (const provider of PROVIDERS) {
    const result = await runProvider(provider, { env: {}, fetchImpl: neverFetch });
    assert.equal(result.state, 'NEEDS_AUTHENTICATION');
  }
  for (const project of ['phc-cockpit-demo', 'publichousecreative-tools']) {
    const result = await runProvider('google-ads', { env: { ...env, LFNYC_GOOGLE_CLOUD_PROJECT: project }, fetchImpl: neverFetch });
    assert.equal(result.state, 'PROTECTED_PROJECT_REJECTED');
  }
});

test('credentials only travel in authorization headers; redirects are refused', async () => {
  const calls = [];
  await runProvider('search-console', { env, now, fetchImpl: responses(fixture['search-console'], calls) });
  for (const { url, options } of calls) {
    assert.equal(url.includes(token), false);
    assert.equal(options.body?.includes(token) ?? false, false);
    assert.equal(options.headers.Authorization, `Bearer ${token}`);
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers['x-goog-user-project'], env.LFNYC_GOOGLE_CLOUD_PROJECT);
  }
});

test('unrelated Cloud projects are rejected even if not named PHC', async () => {
  const result = await runProvider('ga4', { env: { ...env, LFNYC_GOOGLE_CLOUD_PROJECT: 'another-client-project' }, fetchImpl: () => { throw new Error('Must not request'); } });
  assert.equal(result.state, 'WRONG_GOOGLE_CLOUD_PROJECT');
});

for (const provider of PROVIDERS) {
  test(`${provider} verifies a successful authenticated read without claiming launch readiness`, async () => {
    const result = await runProvider(provider, { env, now, fetchImpl: responses(fixture[provider]) });
    assert.equal(result.state, 'VERIFIED_READ');
    assert.equal(result.checkedAt, now.toISOString());
    assert.equal(JSON.stringify(result).includes(token), false);
  });
}

test('wrong Google and Meta account responses stop further requests', async () => {
  for (const [provider, body, state] of [
    ['search-console', { siteUrl: 'sc-domain:another-company.com' }, 'WRONG_SEARCH_CONSOLE_PROPERTY'],
    ['google-ads', { results: [{ customer: { id: '123' } }] }, 'WRONG_GOOGLE_ADS_CUSTOMER'],
    ['meta', { account_id: '123' }, 'WRONG_META_ACCOUNT'],
  ]) {
    const calls = [];
    const result = await runProvider(provider, { env, now, fetchImpl: responses([body], calls) });
    assert.equal(result.state, state);
    assert.equal(calls.length, 1);
  }
});

test('Google onboarding drafts are not inferred from an empty campaign response', async () => {
  const result = await runProvider('google-ads', { env, now, fetchImpl: responses(fixture['google-ads']) });
  assert.equal(result.data.allReturnedCampaignsPaused, null);
  assert.match(result.data.note, /does not verify the onboarding draft/);
});

test('inherited Meta pause cannot be reported as all configured switches off', async () => {
  const bodies = structuredClone(fixture.meta);
  bodies[3].data[0].status = 'ACTIVE';
  bodies[3].data[0].effective_status = 'CAMPAIGN_PAUSED';
  const result = await runProvider('meta', { env, now, fetchImpl: responses(bodies) });
  assert.equal(result.data.allConfiguredPaused, false);
});

test('missing Meta ads are inconclusive rather than all paused', async () => {
  const bodies = structuredClone(fixture.meta);
  bodies[3].data = [];
  const result = await runProvider('meta', { env, now, fetchImpl: responses(bodies) });
  assert.equal(result.data.allConfiguredPaused, null);
});

test('pagination is explicitly incomplete and never follows arbitrary provider links', async () => {
  const calls = [];
  const result = await runProvider('meta', { env, now, fetchImpl: responses([{ paging: { next: `https://untrusted.invalid/?access_token=${token}` } }], calls) });
  assert.equal(result.state, 'INCOMPLETE_PAGINATED_RESULT');
  assert.equal(calls.length, 1);
  assert.equal(JSON.stringify(result).includes(token), false);
});

test('provider and network failures cannot expose tokens or raw error bodies', async () => {
  const api = await runProvider('ga4', { env, now, fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({ error: { status: 'PERMISSION_DENIED', message: token, details: [{ reason: token }] } }) }) });
  assert.equal(api.state, 'API_ERROR');
  assert.deepEqual(api.codes, ['PERMISSION_DENIED']);
  const network = await runProvider('meta', { env, now, fetchImpl: async () => { throw new Error(token); } });
  assert.equal(network.state, 'REQUEST_FAILED');
  assert.equal(JSON.stringify([api, network]).includes(token), false);
});

test('empty or malformed GA4 success bodies do not become verified reports', async () => {
  const result = await runProvider('ga4', { env, now, fetchImpl: responses([{}, {}]) });
  assert.equal(result.state, 'INVALID_GA4_RESPONSE');
});

test('GA4 headerless empty reports remain empty without inventing leads', async () => {
  const empty = { kind: 'analyticsData#runReport', metadata: { timeZone: 'America/Phoenix', currencyCode: 'USD' } };
  const result = await runProvider('ga4', { env, now, fetchImpl: responses([fixture.ga4[0], empty]) });
  assert.equal(result.state, 'VERIFIED_READ');
  assert.deepEqual(result.data.leads.metrics, ['eventCount']);
  assert.deepEqual(result.data.leads.values, []);
  assert.equal(result.data.leads.empty, true);
});

test('GA4 report identity does not excuse missing or incorrect headers on populated reports', async () => {
  for (const malformed of [
    { kind: 'analyticsData#runReport', rows: [{ metricValues: [{ value: '1' }] }] },
    { kind: 'analyticsData#runReport', metricHeaders: [{ name: 'anotherMetric' }], rows: [] },
  ]) {
    const result = await runProvider('ga4', { env, now, fetchImpl: responses([fixture.ga4[0], malformed]) });
    assert.equal(result.state, 'INVALID_GA4_RESPONSE');
  }
});

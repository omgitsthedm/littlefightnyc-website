#!/usr/bin/env node
// Local operator tool. No billing, campaign mutation, credential storage or scheduling.
// Official REST contracts checked 2026-09-14:
// https://developers.google.com/webmaster-tools/v1/sites/get
// https://developers.google.com/webmaster-tools/v1/searchanalytics/query
// https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/runReport
// https://developers.google.com/google-ads/api/rest/common/search
// https://developers.google.com/google-ads/api/docs/api-policy/developer-token
// https://github.com/facebook/facebook-python-business-sdk
import { pathToFileURL } from 'node:url';

export const TARGETS = Object.freeze({
  googleCloud: 'rising-exchange-502906-d4', // LFNYC OpenSEO, verified in Cloud Console.
  searchConsole: 'sc-domain:littlefightnyc.com',
  ga4: '524790284',
  googleAds: '2908718882',
  conversion: '7766724231',
  meta: '2197690004134461',
  metaCampaign: '120256788564490399',
});
export const PROVIDERS = Object.freeze(['search-console', 'ga4', 'google-ads', 'meta']);
const TOKEN_ENV = Object.freeze({
  'search-console': 'LFNYC_SEARCH_CONSOLE_ACCESS_TOKEN',
  ga4: 'LFNYC_GA4_ACCESS_TOKEN',
  'google-ads': 'LFNYC_GOOGLE_ADS_ACCESS_TOKEN',
  meta: 'LFNYC_META_ACCESS_TOKEN',
});
const SC = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(TARGETS.searchConsole)}`;
const GA4 = `https://analyticsdata.googleapis.com/v1beta/properties/${TARGETS.ga4}:runReport`;
const ADS = `https://googleads.googleapis.com/v25/customers/${TARGETS.googleAds}/googleAds:search`;
const META = 'https://graph.facebook.com/v26.0';

function check(condition, code) {
  if (!condition) throw new Error(code);
}

function reportingRange(now) {
  // Conservative reporting window; Search Console also explicitly requests final data.
  const end = new Date(now);
  check(Number.isFinite(end.getTime()), 'INVALID_DATE');
  end.setUTCDate(end.getUTCDate() - 3);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 27);
  return { startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) };
}

export function requestPlan(provider, now = new Date()) {
  check(PROVIDERS.includes(provider), 'UNKNOWN_PROVIDER');
  const range = reportingRange(now);
  const get = (name, url) => ({ name, method: 'GET', url });
  const post = (name, url, body) => ({ name, method: 'POST', url, body });
  if (provider === 'search-console') return [
    get('property', SC),
    get('sitemaps', `${SC}/sitemaps`),
    post('search', `${SC}/searchAnalytics/query`, { ...range, type: 'web', dataState: 'final', dimensions: ['date'], rowLimit: 28 }),
  ];
  if (provider === 'ga4') return [
    post('traffic', GA4, { dateRanges: [range], metrics: [{ name: 'sessions' }, { name: 'totalUsers' }], limit: '1' }),
    post('leads', GA4, { dateRanges: [range], metrics: [{ name: 'eventCount' }], dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { matchType: 'EXACT', value: 'generate_lead' } } }, limit: '1' }),
  ];
  if (provider === 'google-ads') return [
    post('customer', ADS, { query: 'SELECT customer.id, customer.descriptive_name, customer.status, customer.currency_code, customer.time_zone FROM customer' }),
    post('campaigns', ADS, { query: "SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign.optimization_score FROM campaign WHERE campaign.status != 'REMOVED' LIMIT 100" }),
    post('conversion', ADS, { query: `SELECT conversion_action.id, conversion_action.name, conversion_action.status, conversion_action.primary_for_goal, conversion_action.counting_type, conversion_action.click_through_lookback_window_days FROM conversion_action WHERE conversion_action.id = ${TARGETS.conversion}` }),
  ];
  const node = (id, fields) => `${META}/${id}?${new URLSearchParams({ fields })}`;
  const edge = (name, fields) => `${META}/${TARGETS.metaCampaign}/${name}?${new URLSearchParams({ fields, limit: '100' })}`;
  return [
    get('account', node(`act_${TARGETS.meta}`, 'id,account_id,name,account_status,currency,timezone_name')),
    get('campaign', node(TARGETS.metaCampaign, 'id,account_id,name,status,effective_status')),
    get('adsets', edge('adsets', 'id,account_id,name,status,effective_status')),
    get('ads', edge('ads', 'id,account_id,name,status,effective_status')),
  ];
}

// Responses and exception messages may contain tokens. Only fixed fields and error
// codes leave this module; raw request/response logging is deliberately unavailable.
function fields(object, names) {
  return Object.fromEntries(names.filter((key) => Object.hasOwn(object, key)).map((key) => [key, object[key]]));
}

function safeCode(value) {
  const text = String(value ?? '');
  return /^[A-Z][A-Z0-9_]{1,100}$/.test(text) ? text : undefined;
}

function providerError(body, status) {
  const codes = new Set();
  const error = body?.error;
  if (safeCode(error?.status)) codes.add(error.status);
  if (Number.isInteger(error?.code)) codes.add(`CODE_${error.code}`);
  for (const detail of error?.details ?? []) {
    if (safeCode(detail.reason)) codes.add(detail.reason);
    for (const item of detail.errors ?? []) {
      for (const value of Object.values(item.errorCode ?? {})) if (safeCode(value)) codes.add(value);
    }
  }
  return { httpStatus: status, codes: [...codes] };
}

function summarize(provider, responses, now) {
  if (provider === 'search-console') {
    const site = responses.property;
    check(site?.siteUrl === TARGETS.searchConsole, 'WRONG_SEARCH_CONSOLE_PROPERTY');
    check(['siteOwner', 'siteFullUser', 'siteRestrictedUser'].includes(site.permissionLevel), 'SEARCH_CONSOLE_ACCESS_UNVERIFIED');
    return {
      property: site.siteUrl, permission: site.permissionLevel, range: reportingRange(now),
      sitemaps: (responses.sitemaps.sitemap ?? []).map((s) => fields(s, ['path', 'lastSubmitted', 'lastDownloaded', 'isPending', 'warnings', 'errors'])),
      dailySearch: (responses.search.rows ?? []).map((row) => fields(row, ['keys', 'clicks', 'impressions', 'ctr', 'position'])),
      note: 'Final Search Console data in Pacific time. Missing days are not filled with invented zeroes.',
    };
  }
  if (provider === 'ga4') {
    const report = (data, expectedMetrics) => {
      const names = (data.metricHeaders ?? []).map((h) => h.name);
      // GA4 can omit headers and rows for a valid report with no matching events.
      const emptyReport = data.kind === 'analyticsData#runReport' && names.length === 0
        && (data.rows ?? []).length === 0 && (data.rowCount ?? 0) === 0;
      check(emptyReport || JSON.stringify(names) === JSON.stringify(expectedMetrics), 'INVALID_GA4_RESPONSE');
      return {
        metrics: expectedMetrics,
        values: (data.rows ?? []).map((r) => (r.metricValues ?? []).map((v) => v.value)),
        empty: (data.rows ?? []).length === 0,
        metadata: fields(data.metadata ?? {}, ['timeZone', 'currencyCode', 'dataLossFromOtherRow', 'subjectToThresholding', 'samplingMetadatas']),
      };
    };
    return { property: TARGETS.ga4, range: reportingRange(now), traffic: report(responses.traffic, ['sessions', 'totalUsers']), leads: report(responses.leads, ['eventCount']), note: 'Empty reports contain no returned rows; no zeroes are invented. Recorded generate_lead events include internal tests; they are not qualified leads or paid returns.' };
  }
  if (provider === 'google-ads') {
    const customers = responses.customer.results ?? [];
    check(customers.length === 1 && String(customers[0].customer?.id) === TARGETS.googleAds, 'WRONG_GOOGLE_ADS_CUSTOMER');
    const campaigns = (responses.campaigns.results ?? []).map((r) => fields(r.campaign, ['id', 'name', 'status', 'advertisingChannelType', 'optimizationScore']));
    const conversions = (responses.conversion.results ?? []).map((r) => fields(r.conversionAction, ['id', 'name', 'status', 'primaryForGoal', 'countingType', 'clickThroughLookbackWindowDays']));
    check(conversions.every((c) => String(c.id) === TARGETS.conversion), 'WRONG_GOOGLE_ADS_CONVERSION');
    return {
      customer: fields(customers[0].customer, ['id', 'descriptiveName', 'status', 'currencyCode', 'timeZone']),
      campaigns, conversions,
      allReturnedCampaignsPaused: campaigns.length ? campaigns.every((c) => c.status === 'PAUSED') : null,
      note: 'An empty API campaign list does not verify the onboarding draft. Native draft 10213868691 and the 100-point gate still require their own evidence.',
    };
  }
  check(String(responses.account.account_id) === TARGETS.meta, 'WRONG_META_ACCOUNT');
  check(responses.campaign.id === TARGETS.metaCampaign && responses.campaign.account_id === TARGETS.meta, 'WRONG_META_CAMPAIGN');
  const nodes = [responses.campaign, ...(responses.adsets.data ?? []), ...(responses.ads.data ?? [])];
  check(nodes.every((node) => node.account_id === TARGETS.meta), 'WRONG_META_CHILD_ACCOUNT');
  const pick = (n) => fields(n, ['id', 'name', 'status', 'effective_status']);
  return {
    account: fields(responses.account, ['id', 'account_id', 'name', 'account_status', 'currency', 'timezone_name']),
    campaign: pick(responses.campaign), adsets: (responses.adsets.data ?? []).map(pick), ads: (responses.ads.data ?? []).map(pick),
    allConfiguredPaused: (responses.adsets.data ?? []).length > 0 && (responses.ads.data ?? []).length === 2 ? nodes.every((n) => n.status === 'PAUSED') : null,
    note: 'Configured and effective statuses are distinct. No score, delivery, billing or creative-format verification is inferred from status alone.',
  };
}

export async function runProvider(provider, { env = process.env, fetchImpl = fetch, now = new Date() } = {}) {
  const plan = requestPlan(provider, now);
  const token = env[TOKEN_ENV[provider]];
  if (!token) return { provider, state: 'NEEDS_AUTHENTICATION', requiredEnvironment: TOKEN_ENV[provider] };
  if (provider !== 'meta' && !/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(env.LFNYC_GOOGLE_CLOUD_PROJECT ?? '')) {
    return { provider, state: 'NEEDS_LITTLE_FIGHT_CLOUD_PROJECT', requiredEnvironment: 'LFNYC_GOOGLE_CLOUD_PROJECT' };
  }
  if (provider !== 'meta' && /phc|public.?house/i.test(env.LFNYC_GOOGLE_CLOUD_PROJECT)) {
    return { provider, state: 'PROTECTED_PROJECT_REJECTED' };
  }
  if (provider !== 'meta' && env.LFNYC_GOOGLE_CLOUD_PROJECT !== TARGETS.googleCloud) {
    return { provider, state: 'WRONG_GOOGLE_CLOUD_PROJECT', expectedProject: TARGETS.googleCloud };
  }
  const responses = {};
  for (const request of plan) {
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
    if (request.body) headers['Content-Type'] = 'application/json';
    if (provider !== 'meta') headers['x-goog-user-project'] = env.LFNYC_GOOGLE_CLOUD_PROJECT;
    let response;
    try {
      response = await fetchImpl(request.url, { method: request.method, headers, body: request.body ? JSON.stringify(request.body) : undefined, redirect: 'error', signal: AbortSignal.timeout(20000) });
    } catch {
      return { provider, state: 'REQUEST_FAILED', operation: request.name };
    }
    let body;
    try { body = await response.json(); } catch { return { provider, state: 'INVALID_RESPONSE', operation: request.name, httpStatus: response.status }; }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { provider, state: 'INVALID_RESPONSE', operation: request.name };
    if (!response.ok || body.error) {
      const detail = providerError(body, response.status);
      // Even a provider error that echoes a credential must not expose it.
      detail.codes = detail.codes.filter((code) => !code.includes(token));
      return { provider, state: 'API_ERROR', operation: request.name, ...detail };
    }
    if (body.nextPageToken || body.paging?.next) return { provider, state: 'INCOMPLETE_PAGINATED_RESULT', operation: request.name };
    responses[request.name] = body;
    // Verify account identity before querying related resources.
    if (request.name === 'property' && body.siteUrl !== TARGETS.searchConsole) return { provider, state: 'WRONG_SEARCH_CONSOLE_PROPERTY' };
    if (request.name === 'customer' && (body.results?.length !== 1 || String(body.results[0].customer?.id) !== TARGETS.googleAds)) return { provider, state: 'WRONG_GOOGLE_ADS_CUSTOMER' };
    if (request.name === 'account' && String(body.account_id) !== TARGETS.meta) return { provider, state: 'WRONG_META_ACCOUNT' };
    if (request.name === 'campaign' && (body.id !== TARGETS.metaCampaign || body.account_id !== TARGETS.meta)) return { provider, state: 'WRONG_META_CAMPAIGN' };
  }
  try {
    return { provider, state: 'VERIFIED_READ', checkedAt: now.toISOString(), data: summarize(provider, responses, now) };
  } catch (error) {
    return { provider, state: safeCode(error.message) ?? 'INVALID_RESPONSE' };
  }
}

export async function main(args, env = process.env) {
  const mode = args[0] ?? '--plan';
  check(['--plan', '--live', '--help'].includes(mode), 'Use --plan, --live or --help. No write operations are supported.');
  if (mode === '--help') return {
    usage: 'node app/scripts/marketing-apis.mjs [--plan|--live] [search-console|ga4|google-ads|meta ...]',
    tokens: TOKEN_ENV, googleProject: 'LFNYC_GOOGLE_CLOUD_PROJECT',
    scopes: { 'search-console': 'https://www.googleapis.com/auth/webmasters.readonly', ga4: 'https://www.googleapis.com/auth/analytics.readonly', 'google-ads': 'https://www.googleapis.com/auth/adwords', meta: 'ads_read' },
    authentication: 'Use provider-approved OAuth. Inject short-lived tokens through the process environment; this command never reads credential files, browser sessions, ADC or the default gcloud account.',
    restrictions: 'Only fixed Little Fight account reads. Google Ads OAuth permits management, but this command exposes no mutation operation. No credential values in arguments, source, output or saved reports.',
  };
  const selected = args.slice(1).length ? [...new Set(args.slice(1))] : PROVIDERS;
  check(selected.every((p) => PROVIDERS.includes(p)), 'UNKNOWN_PROVIDER');
  if (mode === '--plan') return { mode: 'LOCAL_PLAN_ONLY', targets: TARGETS, requests: selected.map((provider) => ({ provider, operations: requestPlan(provider) })) };
  const results = [];
  for (const provider of selected) results.push(await runProvider(provider, { env }));
  return { mode: 'READ_ONLY', results };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await main(process.argv.slice(2));
    console.log(JSON.stringify(result, null, 2));
    if (result.results?.some((r) => r.state !== 'VERIFIED_READ')) process.exitCode = 2;
  } catch (error) {
    console.error(safeCode(error.message) ?? 'Invalid arguments. Use --help.');
    process.exitCode = 2;
  }
}

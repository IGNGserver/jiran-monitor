'use strict';

const { sendBuffer, sendJson } = require('../shared/http');
const { analyticsCsv } = require('./usage-analytics');

function createUsageRoutes({ usageAnalytics, getUsageRange, errorMessageForApi }) {
  async function analytics(res, url) {
    try {
      const result = await usageAnalytics.query(url.searchParams);
      if (url.searchParams.get('format') === 'csv') {
        return sendBuffer(res, 200, analyticsCsv(result), 'text/csv; charset=utf-8', {
          'content-disposition': `attachment; filename="usage-${result.requestedRange.startDate}-${result.requestedRange.endDate}.csv"`,
          'x-usage-source': result.source,
          'x-usage-revision': result.revision,
          'x-usage-truncated': String(result.truncated)
        });
      }
      return sendJson(res, 200, result, { etag: `"${result.revision}"` });
    } catch (error) {
      return sendJson(res, Number(error.status) || 500, {
        error: error.code || 'usage_analytics_failed',
        message: errorMessageForApi(error)
      });
    }
  }

  async function range(res, url) {
    try {
      return sendJson(res, 200, await getUsageRange({
        from: url.searchParams.get('from'),
        to: url.searchParams.get('to'),
        startDate: url.searchParams.get('startDate') || url.searchParams.get('since'),
        endDate: url.searchParams.get('endDate') || url.searchParams.get('until'),
        startHour: url.searchParams.get('startHour'),
        endHour: url.searchParams.get('endHour'),
        tz: url.searchParams.get('tz')
      }));
    } catch (error) {
      const status = error.code === 'invalid_range' ? 400 : error.status === 422 ? 422 : 500;
      return sendJson(res, status, { error: error.code || 'bad_request', message: error.message });
    }
  }

  return { analytics, range };
}

module.exports = { createUsageRoutes };

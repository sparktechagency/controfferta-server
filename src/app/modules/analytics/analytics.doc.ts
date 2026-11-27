import { registerApiRoute } from '../../../helpers/openapi-helper';

export function registerAnalyticsDocs() {
  const registerAnalytics = (opts: Parameters<typeof registerApiRoute>[0]) => {
    registerApiRoute({ tags: ['Analytics'], ...opts });
  };

  registerAnalytics({
    method: 'get',
    path: '/analytics/provider/overview',
    summary: 'Get provider dashboard overview statistics',
    isAuth: true,
  });

  registerAnalytics({
    method: 'get',
    path: '/analytics/admin/overview',
    summary: 'Get admin dashboard overview statistics',
    isAuth: true,
  });
}

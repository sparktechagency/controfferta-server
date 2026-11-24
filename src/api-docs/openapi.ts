import {
  OpenAPIRegistry,
  OpenApiGeneratorV3,
} from '@asteasolutions/zod-to-openapi';
import { registerAuthDocs } from '../app/modules/auth/auth.doc';
import { registerCategoryDocs } from '../app/modules/category/category.doc';
import { registerCreditPackageDocs } from '../app/modules/creditPackage/creditPackage.doc';
import { registerCreditPurchaseDocs } from '../app/modules/creditPurchase/creditPurchase.doc';
import { registerCreditLedgerDocs } from '../app/modules/creditLedger/creditLedger.doc';
import { registerTransactionDocs } from '../app/modules/transaction/transaction.doc';
import { registerLeadDocs } from '../app/modules/lead/lead.doc';
import { registerLeadAccessDocs } from '../app/modules/leadAccess/leadAccess.doc';
import { registerPlatformReviewDocs } from '../app/modules/platformReview/platformReview.doc';
import { registerBlogDocs } from '../app/modules/blog/blog.doc';
import { registerSettingDocs } from '../app/modules/setting/setting.doc';
import { registerSupportDocs } from '../app/modules/support/support.doc';
import { registerDisclaimerDocs } from '../app/modules/disclaimer/disclaimer.doc';
import { registerNotificationDocs } from '../app/modules/notification/notification.doc';
import { registerUserDocs } from '../app/modules/user/user.doc';
import { registerMediaUploadDocs } from '../app/modules/mediaUpload/mediaUpload.doc';
import { registerAnalyticsDocs } from '../app/modules/analytics/analytics.doc';
import config from '../config';

export const registry = new OpenAPIRegistry();

// Register Bearer Auth (optional, for secured endpoints)
registry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
});

export function generateOpenApiDocumentV1() {
  registerAuthDocs();
  registerUserDocs();
  registerCategoryDocs();
  registerLeadDocs();
  registerLeadAccessDocs();
  registerCreditLedgerDocs();
  registerCreditPackageDocs();
  registerCreditPurchaseDocs();
  registerTransactionDocs();
  registerPlatformReviewDocs();
  registerNotificationDocs();
  registerMediaUploadDocs();
  registerBlogDocs();
  registerSettingDocs();
  registerDisclaimerDocs();
  registerSupportDocs();
  registerAnalyticsDocs();

  const generator = new OpenApiGeneratorV3(registry.definitions);

  return generator.generateDocument({
    openapi: '3.0.3',
    info: {
      title: `${config.server_name} Backend API`,
      version: '1.0.0',
      description: 'API documentation generated automatically from Zod schemas',
    },
    servers: [{ url: '/api/v1' }],
  });
}

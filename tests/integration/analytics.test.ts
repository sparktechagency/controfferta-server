import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../../src/app';
import { Category } from '../../src/app/modules/category/category.model';
import { CreditLedgerType } from '../../src/app/modules/creditLedger/creditLedger.constant';
import { CreditLedger } from '../../src/app/modules/creditLedger/creditLedger.model';
import { LeadStatus } from '../../src/app/modules/lead/lead.constant';
import { Lead } from '../../src/app/modules/lead/lead.model';
import { LeadAccessStatus } from '../../src/app/modules/leadAccess/leadAccess.constant';
import { LeadAccess } from '../../src/app/modules/leadAccess/leadAccess.model';
import { BusinessType } from '../../src/app/modules/provider/provider.constant';
import { Provider } from '../../src/app/modules/provider/provider.model';
import { CreditPaymentStatus } from '../../src/app/modules/creditPurchase/creditPurchase.constant';
import { CreditPurchase } from '../../src/app/modules/creditPurchase/creditPurchase.model';
import { CreditPackage } from '../../src/app/modules/creditPackage/creditPackage.model';
import { UserRole } from '../../src/app/modules/user/user.constant';
import { User } from '../../src/app/modules/user/user.model';
import { authHeader } from '../helpers/auth.helper';
import { createTestUser } from '../helpers/user.helper';

describe('Analytics API', () => {
  it('returns 401 when no auth token is provided', async () => {
    const res = await request(app).get('/api/v1/analytics/provider/overview');
    expect(res.status).toBe(401);
  });

  it('returns 403 when user is not a provider', async () => {
    const { token: clientToken } = await createTestUser({
      email: 'client-analytics@example.com',
      role: UserRole.Client,
    });

    const res = await request(app)
      .get('/api/v1/analytics/provider/overview')
      .set('Authorization', authHeader(clientToken));
    expect(res.status).toBe(403);
  });

  it('returns 404 when provider profile does not exist', async () => {
    const { token: providerToken } = await createTestUser({
      email: 'noprofile-analytics@example.com',
      role: UserRole.Provider,
    });

    const res = await request(app)
      .get('/api/v1/analytics/provider/overview')
      .set('Authorization', authHeader(providerToken));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Provider profile not found');
  });

  it('returns provider dashboard overview statistics matching KPI metrics', async () => {
    const category = await Category.create({
      name: 'Photovoltaic',
      description: 'Solar panel installations',
      creditCost: 20,
    });

    const { user: providerUser, token: providerToken } = await createTestUser({
      email: 'provider-analytics@example.com',
      role: UserRole.Provider,
    });

    const provider = await Provider.create({
      user: providerUser._id,
      businessName: 'Rahad Solar Energy',
      businessType: BusinessType.Company,
      creditBalance: 130,
    });
    await User.updateOne({ _id: providerUser._id }, { roleRef: provider._id });

    // Create 2 accepted leads and 1 pending lead
    const lead1 = await Lead.create({
      category: category._id,
      title: 'Solar roof installation',
      description: '6kW solar system with battery storage',
      address: 'Via Roma 10, Milano',
      budgetRange: { minimum: 5000, maximum: 10000 },
      timeline: 'Within 3 months',
      client: {
        name: 'Client One',
        email: 'client1@example.com',
        phone: { countryCode: '+39', number: '3331112233' },
        address: 'Via Roma 10, Milano',
      },
      status: LeadStatus.Accepted,
    });

    await Lead.create({
      category: category._id,
      title: 'Commercial solar plant',
      description: '50kW commercial plant',
      address: 'Via Torino 25, Milano',
      budgetRange: { minimum: 20000, maximum: 50000 },
      timeline: 'Within 6 months',
      client: {
        name: 'Client Two',
        email: 'client2@example.com',
        phone: { countryCode: '+39', number: '3334445566' },
        address: 'Via Torino 25, Milano',
      },
      status: LeadStatus.Accepted,
    });

    await Lead.create({
      category: category._id,
      title: 'Draft lead under review',
      description: 'Small residential project',
      address: 'Corso Buenos Aires 1, Milano',
      budgetRange: { minimum: 1000, maximum: 2000 },
      timeline: 'Immediately',
      client: {
        name: 'Client Three',
        email: 'client3@example.com',
        phone: { countryCode: '+39', number: '3337778899' },
        address: 'Corso Buenos Aires 1, Milano',
      },
      status: LeadStatus.Pending,
    });

    // Unlocked 1 lead
    await LeadAccess.create({
      lead: lead1._id,
      provider: provider._id,
      creditCost: 20,
      status: LeadAccessStatus.Unlocked,
      unlockedAt: new Date(),
    });

    // Credit ledger entry for the unlock
    await CreditLedger.create({
      provider: provider._id,
      type: CreditLedgerType.Unlock,
      amount: -20,
      balanceAfter: 130,
      note: 'Unlocked lead: Solar roof installation',
    });

    const res = await request(app)
      .get('/api/v1/analytics/provider/overview')
      .set('Authorization', authHeader(providerToken));

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toBe(
      'Provider dashboard overview retrieved successfully',
    );
    expect(res.body.data).toEqual({
      availableCredits: 130,
      unlockedLeads: 1,
      availableLeads: 2,
      creditsUsed: 20,
    });
  });

  it('admin overview endpoint requires admin auth and returns the 5 key metrics', async () => {
    // 401 without token
    const unauth = await request(app).get('/api/v1/analytics/admin/overview');
    expect(unauth.status).toBe(401);

    const { token: providerToken } = await createTestUser({
      email: 'prov@example.com',
      role: UserRole.Provider,
    });
    // 403 for provider
    const forbidden = await request(app)
      .get('/api/v1/analytics/admin/overview')
      .set('Authorization', authHeader(providerToken));
    expect(forbidden.status).toBe(403);

    const { token: adminToken } = await createTestUser({
      email: 'admin_overview@example.com',
      role: UserRole.Admin,
    });

    const category = await Category.create({
      name: 'Heating & Cooling',
      description: 'HVAC solutions',
      creditCost: 10,
    });

    const { user: companyUser } = await createTestUser({
      email: 'company@example.com',
      role: UserRole.Provider,
    });

    const companyProvider = await Provider.create({
      user: companyUser._id,
      businessName: 'Infissi Group Sri',
      creditBalance: 50,
    });

    // 2 leads
    const lead1 = await Lead.create({
      category: category._id,
      title: 'Boiler setup',
      description: 'New boiler installation',
      address: 'Via Dante 1, Torino',
      budgetRange: { minimum: 2000, maximum: 4000 },
      timeline: 'ASAP',
      client: {
        name: 'Client A',
        email: 'a@example.com',
        phone: { countryCode: '+39', number: '3339998888' },
        address: 'Via Dante 1, Torino',
      },
      status: LeadStatus.Accepted,
    });

    await Lead.create({
      category: category._id,
      title: 'Air conditioning',
      description: 'Split system install',
      address: 'Via Garibaldi 2, Torino',
      budgetRange: { minimum: 1000, maximum: 2000 },
      timeline: 'This month',
      client: {
        name: 'Client B',
        email: 'b@example.com',
        phone: { countryCode: '+39', number: '3337776666' },
        address: 'Via Garibaldi 2, Torino',
      },
      status: LeadStatus.Pending,
    });

    // 1 sold lead
    await LeadAccess.create({
      lead: lead1._id,
      provider: companyProvider._id,
      creditCost: 10,
      status: LeadAccessStatus.Unlocked,
      unlockedAt: new Date(),
    });

    // Credit packages & purchases
    const pkg = await CreditPackage.create({
      name: 'Growth',
      description: 'Growth credit package',
      creditsAmount: 100,
      price: 129,
      stripeProductId: 'prod_test_mock',
      stripePriceId: 'price_test_mock',
    });

    await CreditPurchase.create({
      provider: companyProvider._id,
      package: pkg._id,
      creditsAmount: 100,
      pricing: {
        subtotal: 129,
        discount: 0,
        total: 129,
        currency: 'EUR',
      },
      paymentStatus: CreditPaymentStatus.Paid,
    });

    await CreditPurchase.create({
      provider: companyProvider._id,
      package: pkg._id,
      creditsAmount: 50,
      pricing: {
        subtotal: 49,
        discount: 0,
        total: 49,
        currency: 'EUR',
      },
      paymentStatus: CreditPaymentStatus.Paid,
    });

    // Unpaid purchase should not count towards creditsPurchased total
    await CreditPurchase.create({
      provider: companyProvider._id,
      package: pkg._id,
      creditsAmount: 50,
      pricing: {
        subtotal: 49,
        discount: 0,
        total: 49,
        currency: 'EUR',
      },
      paymentStatus: CreditPaymentStatus.Unpaid,
    });

    const res = await request(app)
      .get('/api/v1/analytics/admin/overview')
      .set('Authorization', authHeader(adminToken));

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toBe(
      'Admin dashboard overview retrieved successfully',
    );
    expect(res.body.data).toEqual({
      totalUsers: 3, // providerUser, adminUser, companyUser
      totalBuyers: 1, // companyProvider
      totalCompanies: 1,
      totalLeads: 2,
      soldLeads: 1,
      creditsPurchased: 178, // 129 + 49
    });

    // Verify subsequent calls hit Redis cache (still returns 2 leads even if a new lead is inserted directly)
    await Lead.create({
      category: category._id,
      title: 'Cached test lead',
      description: 'Lead created directly in DB',
      address: 'Via Roma 1, Torino',
      budgetRange: { minimum: 500, maximum: 1000 },
      timeline: 'ASAP',
      client: {
        name: 'Client C',
        email: 'c@example.com',
        phone: { countryCode: '+39', number: '3330001111' },
        address: 'Via Roma 1, Torino',
      },
      status: LeadStatus.Accepted,
    });

    const cachedRes = await request(app)
      .get('/api/v1/analytics/admin/overview')
      .set('Authorization', authHeader(adminToken));

    expect(cachedRes.status).toBe(200);
    expect(cachedRes.body.data.totalLeads).toBe(2);
  });
});

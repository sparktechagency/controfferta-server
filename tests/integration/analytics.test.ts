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
      totalUsers: 2, // providerUser, companyUser (excluding adminUser)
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

  it('admin revenue-by-category endpoint requires admin auth and calculates proportional revenue correctly', async () => {
    // 401 without token
    const unauth = await request(app).get(
      '/api/v1/analytics/admin/revenue-by-category',
    );
    expect(unauth.status).toBe(401);

    const { token: providerToken } = await createTestUser({
      email: 'prov_rev_cat@example.com',
      role: UserRole.Provider,
    });
    // 403 for provider
    const forbidden = await request(app)
      .get('/api/v1/analytics/admin/revenue-by-category')
      .set('Authorization', authHeader(providerToken));
    expect(forbidden.status).toBe(403);

    const { token: adminToken } = await createTestUser({
      email: 'admin_rev_cat@example.com',
      role: UserRole.Admin,
    });

    // Create 3 categories
    const catWindows = await Category.create({
      name: 'Windows & Doors',
      description: 'Doors and windows',
      creditCost: 30,
    });
    const catSolar = await Category.create({
      name: 'Solar Panels',
      description: 'Solar solutions',
      creditCost: 40,
    });
    const catMoving = await Category.create({
      name: 'Moving',
      description: 'Relocation services',
      creditCost: 15,
    });

    const { user: provUser } = await createTestUser({
      email: 'buyer_provider@example.com',
      role: UserRole.Provider,
    });
    const provProfile = await Provider.create({
      user: provUser._id,
      businessName: 'Top Fixer Ltd',
      creditBalance: 200,
    });

    // Credit package and purchases (€200 total paid revenue)
    const pkg = await CreditPackage.create({
      name: 'Enterprise Package',
      description: 'Enterprise credits',
      creditsAmount: 200,
      price: 200,
      stripeProductId: 'prod_ent_mock',
      stripePriceId: 'price_ent_mock',
    });

    await CreditPurchase.create({
      provider: provProfile._id,
      package: pkg._id,
      creditsAmount: 200,
      pricing: {
        subtotal: 200,
        discount: 0,
        total: 200,
        currency: 'EUR',
      },
      paymentStatus: CreditPaymentStatus.Paid,
    });

    // 2 leads in Windows & Doors
    const leadWin1 = await Lead.create({
      category: catWindows._id,
      title: 'Double glazing windows',
      description: 'Install PVC windows',
      address: 'Via Garibaldi 10, Torino',
      budgetRange: { minimum: 3000, maximum: 5000 },
      timeline: 'Immediately',
      client: {
        name: 'Client Win1',
        email: 'win1@example.com',
        phone: { countryCode: '+39', number: '3331112233' },
        address: 'Via Garibaldi 10, Torino',
      },
      status: LeadStatus.Accepted,
    });
    const leadWin2 = await Lead.create({
      category: catWindows._id,
      title: 'Security front door',
      description: 'Armored door install',
      address: 'Via Garibaldi 12, Torino',
      budgetRange: { minimum: 2000, maximum: 4000 },
      timeline: 'This month',
      client: {
        name: 'Client Win2',
        email: 'win2@example.com',
        phone: { countryCode: '+39', number: '3331112234' },
        address: 'Via Garibaldi 12, Torino',
      },
      status: LeadStatus.Accepted,
    });

    // 1 lead in Solar Panels
    const leadSolar1 = await Lead.create({
      category: catSolar._id,
      title: 'Rooftop Solar',
      description: 'Residential solar panels',
      address: 'Via Po 5, Torino',
      budgetRange: { minimum: 6000, maximum: 9000 },
      timeline: 'Next month',
      client: {
        name: 'Client Solar',
        email: 'solar@example.com',
        phone: { countryCode: '+39', number: '3335556677' },
        address: 'Via Po 5, Torino',
      },
      status: LeadStatus.Accepted,
    });

    // Unlock: 2 leads in Windows (30 credits each = 60 total)
    await LeadAccess.create({
      lead: leadWin1._id,
      provider: provProfile._id,
      creditCost: 30,
      status: LeadAccessStatus.Unlocked,
      unlockedAt: new Date(),
    });
    await LeadAccess.create({
      lead: leadWin2._id,
      provider: provProfile._id,
      creditCost: 30,
      status: LeadAccessStatus.Unlocked,
      unlockedAt: new Date(),
    });

    // Unlock: 1 lead in Solar (40 credits = 40 total)
    await LeadAccess.create({
      lead: leadSolar1._id,
      provider: provProfile._id,
      creditCost: 40,
      status: LeadAccessStatus.Unlocked,
      unlockedAt: new Date(),
    });

    // Moving has 0 unlocks.
    // Total credits spent across all categories = 60 + 40 = 100 credits.
    // Total revenue = 200 EUR.
    // Windows: 60/100 * 200 = 120 EUR (60.0%)
    // Solar: 40/100 * 200 = 80 EUR (40.0%)
    // Moving: 0 EUR (0.0%)

    const res = await request(app)
      .get('/api/v1/analytics/admin/revenue-by-category')
      .set('Authorization', authHeader(adminToken));

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toBe(
      'Admin revenue by category retrieved successfully',
    );
    expect(Array.isArray(res.body.data)).toBe(true);

    const winItem = res.body.data.find(
      (item: { categoryId: string }) =>
        item.categoryId === catWindows._id.toString(),
    );
    const solarItem = res.body.data.find(
      (item: { categoryId: string }) =>
        item.categoryId === catSolar._id.toString(),
    );
    const movingItem = res.body.data.find(
      (item: { categoryId: string }) =>
        item.categoryId === catMoving._id.toString(),
    );

    expect(winItem).toEqual({
      categoryId: catWindows._id.toString(),
      categoryName: 'Windows & Doors',
      revenue: 120,
      currency: 'EUR',
      percentage: 60,
      unlockedLeadsCount: 2,
      creditsSpent: 60,
    });

    expect(solarItem).toEqual({
      categoryId: catSolar._id.toString(),
      categoryName: 'Solar Panels',
      revenue: 80,
      currency: 'EUR',
      percentage: 40,
      unlockedLeadsCount: 1,
      creditsSpent: 40,
    });

    expect(movingItem).toEqual({
      categoryId: catMoving._id.toString(),
      categoryName: 'Moving',
      revenue: 0,
      currency: 'EUR',
      percentage: 0,
      unlockedLeadsCount: 0,
      creditsSpent: 0,
    });

    // Verify sorted descending by revenue
    const revenues = res.body.data.map(
      (item: { revenue: number }) => item.revenue,
    );
    for (let i = 0; i < revenues.length - 1; i++) {
      expect(revenues[i]).toBeGreaterThanOrEqual(revenues[i + 1]);
    }

    // Verify cache hit
    const cachedRes = await request(app)
      .get('/api/v1/analytics/admin/revenue-by-category')
      .set('Authorization', authHeader(adminToken));

    expect(cachedRes.status).toBe(200);
    expect(cachedRes.body.data).toEqual(res.body.data);
  });

  it('admin revenue-by-category distributes purchase revenue to provider interested categories when no leads are unlocked yet', async () => {
    const { token: adminToken } = await createTestUser({
      email: 'admin_no_unlocks@example.com',
      role: UserRole.Admin,
    });

    const catRoof = await Category.create({
      name: 'Roofing Services',
      description: 'Roofing work',
      creditCost: 20,
    });
    const catPlumbing = await Category.create({
      name: 'Plumbing Services',
      description: 'Plumbing work',
      creditCost: 20,
    });
    const catOther = await Category.create({
      name: 'Electrician Services',
      description: 'Electrical work',
      creditCost: 20,
    });

    const { user: provUser } = await createTestUser({
      email: 'buyer_provider_interested@example.com',
      role: UserRole.Provider,
    });

    const provProfile = await Provider.create({
      user: provUser._id,
      businessName: 'Roof & Pipe Ltd',
      interestedCategories: [catRoof._id, catPlumbing._id],
      creditBalance: 100,
    });

    const pkg = await CreditPackage.create({
      name: 'Silver Pack',
      description: 'Silver package',
      creditsAmount: 100,
      price: 100,
      stripeProductId: 'prod_silver_mock',
      stripePriceId: 'price_silver_mock',
    });

    // 100 EUR paid purchase, 0 leads unlocked
    await CreditPurchase.create({
      provider: provProfile._id,
      package: pkg._id,
      creditsAmount: 100,
      pricing: {
        subtotal: 100,
        discount: 0,
        total: 100,
        currency: 'EUR',
      },
      paymentStatus: CreditPaymentStatus.Paid,
    });

    const res = await request(app)
      .get('/api/v1/analytics/admin/revenue-by-category')
      .set('Authorization', authHeader(adminToken));

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const roofItem = res.body.data.find(
      (i: { categoryId: string }) => i.categoryId === catRoof._id.toString(),
    );
    const plumbingItem = res.body.data.find(
      (i: { categoryId: string }) =>
        i.categoryId === catPlumbing._id.toString(),
    );
    const otherItem = res.body.data.find(
      (i: { categoryId: string }) => i.categoryId === catOther._id.toString(),
    );

    // 100 EUR split between Roofing (50 EUR) and Plumbing (50 EUR)
    expect(roofItem?.revenue).toBeGreaterThanOrEqual(50);
    expect(plumbingItem?.revenue).toBeGreaterThanOrEqual(50);
    expect(roofItem?.unlockedLeadsCount).toBe(0);
    expect(plumbingItem?.unlockedLeadsCount).toBe(0);
  });
});

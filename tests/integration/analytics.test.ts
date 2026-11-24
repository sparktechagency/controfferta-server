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
});

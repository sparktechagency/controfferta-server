import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../../src/app';
import { Category } from '../../src/app/modules/category/category.model';
import { CreditPackage } from '../../src/app/modules/creditPackage/creditPackage.model';
import { CreditPaymentStatus } from '../../src/app/modules/creditPurchase/creditPurchase.constant';
import { CreditPurchase } from '../../src/app/modules/creditPurchase/creditPurchase.model';
import { LeadStatus } from '../../src/app/modules/lead/lead.constant';
import { Notification } from '../../src/app/modules/notification/notification.model';
import { NotificationType } from '../../src/app/modules/notification/notification.constant';
import { BusinessType } from '../../src/app/modules/provider/provider.constant';
import { Provider } from '../../src/app/modules/provider/provider.model';
import {
  TransactionGateway,
  TransactionReferenceType,
  TransactionStatus,
  TransactionType,
} from '../../src/app/modules/transaction/transaction.constants';
import { Transaction } from '../../src/app/modules/transaction/transaction.model';
import { UserRole } from '../../src/app/modules/user/user.constant';
import { User } from '../../src/app/modules/user/user.model';
import { StripeFulfillment } from '../../src/app/webhooks/stripe/stripe.fulfillment';
import { authHeader } from '../helpers/auth.helper';
import { createTestUser } from '../helpers/user.helper';

describe('Notification API', () => {
  it('lists a user notifications and marks them read', async () => {
    const { user, token } = await createTestUser();
    const note = await Notification.create({
      type: NotificationType.AccountUpdated,
      title: 'Welcome',
      message: 'Your account is ready',
      receiver: user._id,
    });

    const list = await request(app)
      .get('/api/v1/notifications/me')
      .set('Authorization', authHeader(token));
    expect(list.status).toBe(200);
    expect(list.body.data.unreadCount).toBe(1);
    expect(list.body.data.data[0].isRead).toBe(false);

    const one = await request(app)
      .patch(`/api/v1/notifications/read/${note._id}`)
      .set('Authorization', authHeader(token));
    expect(one.status).toBe(200);
    expect(one.body.data.isRead).toBe(true);

    await Notification.create({
      type: NotificationType.PolicyUpdated,
      title: 'Policy',
      message: 'Please review',
      receiver: user._id,
    });

    const all = await request(app)
      .patch('/api/v1/notifications/read-all')
      .set('Authorization', authHeader(token));
    expect(all.status).toBe(200);

    const unread = await Notification.countDocuments({
      receiver: user._id,
      isRead: false,
    });
    expect(unread).toBe(0);
  });

  it('returns 404 when another user marks a notification read', async () => {
    const { user } = await createTestUser();
    const stranger = await createTestUser({ email: 'stranger@example.com' });
    const note = await Notification.create({
      type: NotificationType.AccountUpdated,
      title: 'Private',
      message: 'Only the owner can read this',
      receiver: user._id,
    });

    const hidden = await request(app)
      .patch(`/api/v1/notifications/read/${note._id}`)
      .set('Authorization', authHeader(stranger.token));
    expect(hidden.status).toBe(404);
    expect(hidden.body.success).toBe(false);
    expect(hidden.body.message).toBe('Notification not found');

    const saved = await Notification.findById(note._id);
    expect(saved?.isRead).toBe(false);

    const missing = await request(app)
      .patch('/api/v1/notifications/read/64b000000000000000000001')
      .set('Authorization', authHeader(stranger.token));
    expect(missing.status).toBe(404);
    expect(missing.body.message).toBe('Notification not found');
  });

  it('triggers provider in-app notifications for matching leads, status changes, purchases, and low balance without duplicate notifications', async () => {
    const category = await Category.create({
      name: 'Roofing Solar',
      description: 'Roofing and solar panels',
      creditCost: 15,
    });

    const { token: adminToken } = await createTestUser({
      email: 'admin-note@example.com',
      role: UserRole.Admin,
    });

    const { user: providerUser, token: providerToken } = await createTestUser({
      email: 'provider-note@example.com',
      role: UserRole.Provider,
    });

    const provider = await Provider.create({
      user: providerUser._id,
      businessName: 'Roof Solar Pro',
      businessType: BusinessType.Company,
      interestedCategories: [category._id],
      creditBalance: 20,
    });
    await User.updateOne({ _id: providerUser._id }, { roleRef: provider._id });

    // 1. Create a lead and accept it -> Provider should receive NewMatchingLead notification
    const createLeadRes = await request(app).post('/api/v1/leads/create').send({
      category: category._id.toString(),
      title: 'Solar Installation Milano',
      description: 'Roof solar installation project',
      address: 'Via Dante 1, Milano',
      budgetRange: { minimum: 5000, maximum: 10000 },
      timeline: 'Within 3 months',
      client: {
        name: 'Giuseppe Verdi',
        email: 'giuseppe@example.com',
        phone: { countryCode: '+39', number: '3330001122' },
        address: 'Via Dante 1, Milano',
      },
    });
    expect(createLeadRes.status).toBe(201);
    const leadId = createLeadRes.body.data._id;

    // Accept lead as admin
    const acceptRes = await request(app)
      .patch(`/api/v1/leads/${leadId}/status`)
      .set('Authorization', authHeader(adminToken))
      .send({ status: LeadStatus.Accepted });
    expect(acceptRes.status).toBe(200);

    const matchingLeadNotes = await Notification.find({
      receiver: providerUser._id,
      type: NotificationType.NewMatchingLead,
    });
    expect(matchingLeadNotes).toHaveLength(1);
    expect(matchingLeadNotes[0].referenceId).toBe(leadId);
    expect(matchingLeadNotes[0].title).toBe('New Matching Lead');

    // Accepting again or re-triggering does not create duplicate notification
    const acceptAgain = await request(app)
      .patch(`/api/v1/leads/${leadId}/status`)
      .set('Authorization', authHeader(adminToken))
      .send({ status: LeadStatus.Accepted });
    expect(acceptAgain.status).toBe(400); // Invalid status transition

    // 2. Unlock lead -> Credit balance drops to 5 (<= 10) -> Provider should receive LowCreditBalance notification
    const unlockRes = await request(app)
      .post('/api/v1/lead-accesses/unlock')
      .set('Authorization', authHeader(providerToken))
      .send({ lead: leadId });
    expect(unlockRes.status).toBe(201);

    const lowCreditNotes = await Notification.find({
      receiver: providerUser._id,
      type: NotificationType.LowCreditBalance,
    });
    expect(lowCreditNotes).toHaveLength(1);
    expect(lowCreditNotes[0].title).toBe('Low Credit Balance');

    // 3. Lead status change -> Admin closes lead -> Provider who unlocked receives LeadStatusChanged notification
    const closeRes = await request(app)
      .patch(`/api/v1/leads/${leadId}/status`)
      .set('Authorization', authHeader(adminToken))
      .send({ status: LeadStatus.Closed });
    expect(closeRes.status).toBe(200);

    const statusChangedNotes = await Notification.find({
      receiver: providerUser._id,
      type: NotificationType.LeadStatusChanged,
    });
    expect(statusChangedNotes).toHaveLength(1);
    expect(statusChangedNotes[0].title).toBe('Lead Status Updated');

    // 4. Credit purchase notifications (Success, Failure, Refund)
    const pkg = await CreditPackage.create({
      name: 'Small Pack',
      description: '50 credits package',
      creditsAmount: 50,
      price: 49,
      stripeProductId: 'prod_test_mock123',
      stripePriceId: 'price_test_mock123',
    });

    const tx = await Transaction.create({
      user: providerUser._id,
      reference: {
        type: TransactionReferenceType.CreditPurchase,
      },
      type: TransactionType.Payment,
      gateway: TransactionGateway.Stripe,
      gatewayReferenceId: 'cs_test_mock123',
      amount: 49,
      currency: 'EUR',
      status: TransactionStatus.Pending,
    });

    const purchase = await CreditPurchase.create({
      provider: provider._id,
      package: pkg._id,
      transaction: tx._id,
      creditsAmount: 50,
      pricing: {
        subtotal: 49,
        discount: 0,
        total: 49,
        currency: 'EUR',
      },
      paymentStatus: CreditPaymentStatus.Unpaid,
    });

    // Test fulfill (Success)
    await StripeFulfillment.fulfillCreditPurchase(purchase._id.toString(), {
      gatewayFee: 1.5,
      paymentIntentId: 'pi_test_123',
      paymentMethod: 'card',
    });

    const successNotes = await Notification.find({
      receiver: providerUser._id,
      type: NotificationType.CreditPurchaseSuccess,
    });
    expect(successNotes).toHaveLength(1);
    expect(successNotes[0].referenceId).toBe(purchase._id.toString());

    // Test Refund
    await StripeFulfillment.refundCreditPurchase(purchase._id.toString());
    const refundNotes = await Notification.find({
      receiver: providerUser._id,
      type: NotificationType.CreditRefunded,
    });
    expect(refundNotes).toHaveLength(1);

    // Test Failed purchase notification
    const failedPurchase = await CreditPurchase.create({
      provider: provider._id,
      package: pkg._id,
      transaction: tx._id,
      creditsAmount: 100,
      pricing: {
        subtotal: 99,
        discount: 0,
        total: 99,
        currency: 'EUR',
      },
      paymentStatus: CreditPaymentStatus.Unpaid,
    });

    await StripeFulfillment.failCreditPurchase(
      { metadata: { referenceId: failedPurchase._id.toString() } } as any,
      TransactionStatus.Failed,
    );
    const failedNotes = await Notification.find({
      receiver: providerUser._id,
      type: NotificationType.CreditPurchaseFailed,
    });
    expect(failedNotes).toHaveLength(1);

    // 5. Test API response: GET /api/v1/notifications/me returns notifications with isRead
    const myNotesRes = await request(app)
      .get('/api/v1/notifications/me')
      .set('Authorization', authHeader(providerToken));
    expect(myNotesRes.status).toBe(200);
    expect(myNotesRes.body.data.data.length).toBeGreaterThan(0);
    for (const item of myNotesRes.body.data.data) {
      expect(item.isRead).toBeDefined();
    }
  });
});

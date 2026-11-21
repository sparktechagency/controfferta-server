import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../../src/app';
import config from '../../src/config';
import { Transaction } from '../../src/app/modules/transaction/transaction.model';
import { StripeEvent } from '../../src/app/modules/stripeEvent/stripeEvent.model';
import { harness } from '../harness';

describe('POST /webhooks/stripe', () => {
  beforeEach(() => {
    harness().stripeMock.paymentIntents.retrieve.mockClear();
    harness().stripeMock.webhooks.constructEvent.mockClear();
  });

  it('rejects an invalid signature without the library message', async () => {
    const previous = config.node_env;
    config.node_env = 'production';
    try {
      const res = await request(app)
        .post('/webhooks/stripe')
        .set('Content-Type', 'application/json')
        .set('stripe-signature', 'invalid')
        .send('{}');

      expect(res.status).toBe(400);
      expect(res.text).toBe('Webhook Error');
      expect(harness().stripeMock.paymentIntents.retrieve).not.toHaveBeenCalled();
    } finally {
      config.node_env = previous;
    }
  });

  it('keeps the signature detail out of the development response', async () => {
    const previous = config.node_env;
    config.node_env = 'development';
    try {
      const res = await request(app)
        .post('/webhooks/stripe')
        .set('Content-Type', 'application/json')
        .set('stripe-signature', 'invalid')
        .send('{}');

      expect(res.status).toBe(400);
      expect(res.text).toBe('Webhook Error');
    } finally {
      config.node_env = previous;
    }
  });

  it('records a checkout and ignores a repeated event id', async () => {
    const send = () =>
      request(app)
        .post('/webhooks/stripe')
        .set('Content-Type', 'application/json')
        .set('stripe-signature', 't=1,v1=abc')
        .send('{}');

    const first = await send();
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ received: true });

    const txn = await Transaction.findOne({
      gatewayReferenceId: 'pi_test_mock123',
    });
    expect(txn?.amount).toBe(50);
    expect(txn?.gatewayFee).toBe(1);
    expect(txn?.netAmount).toBe(50);
    expect(txn?.reference.type).toBe('Order');

    const second = await send();
    expect(second.status).toBe(200);
    expect(harness().stripeMock.paymentIntents.retrieve).toHaveBeenCalledTimes(1);
    expect(await StripeEvent.countDocuments()).toBe(1);
    expect(await Transaction.countDocuments()).toBe(1);
  });

  it('handles checkout session completed when balance_transaction is null', async () => {
    harness().stripeMock.paymentIntents.retrieve.mockResolvedValueOnce({
      id: 'pi_test_null_bt',
      latest_charge: {
        id: 'ch_test_null_bt',
        balance_transaction: null,
      },
    });

    harness().stripeMock.webhooks.constructEvent.mockReturnValueOnce({
      id: 'evt_test_null_bt',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_null_bt',
          payment_status: 'paid',
          currency: 'usd',
          amount_total: 7500,
          payment_intent: 'pi_test_null_bt',
          payment_method_types: ['card'],
          metadata: {
            userId: '665f1234567890abcdef1234',
            referenceType: 'Order',
            referenceId: '665f1234567890abcdef9999',
          },
        },
      },
    });

    const res = await request(app)
      .post('/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', 't=1,v1=abc')
      .send('{}');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: true });

    const txn = await Transaction.findOne({
      gatewayReferenceId: 'pi_test_null_bt',
    });
    expect(txn?.amount).toBe(75);
    expect(txn?.gatewayFee).toBe(0);
    expect(txn?.netAmount).toBe(75);
  });

  it('updates gateway fee on charge.updated event', async () => {
    // 1. Setup existing transaction with initial 0 fee
    await Transaction.create({
      uid: 'TXN-CHARGE-UPDATED',
      user: '665f1234567890abcdef1234',
      reference: {
        type: 'Order',
        id: '665f1234567890abcdef5678',
      },
      type: 'payment',
      gateway: 'stripe',
      gatewayReferenceId: 'pi_test_charge_update_123',
      paymentMethod: 'card',
      amount: 100,
      gatewayFee: 0,
      platformFeePercentage: 0,
      platformFee: 0,
      netAmount: 100,
      currency: 'USD',
      status: 'completed',
      isPaid: true,
      paidAt: new Date(),
    });

    // 2. Mock constructEvent to return charge.updated
    harness().stripeMock.webhooks.constructEvent.mockReturnValueOnce({
      id: 'evt_test_charge_updated',
      type: 'charge.updated',
      data: {
        object: {
          id: 'ch_test_charge_update_123',
          payment_intent: 'pi_test_charge_update_123',
          balance_transaction: {
            id: 'txn_test_bt_123',
            amount: 10000,
            fee: 320, // $3.20 fee
            net: 9680,
          },
        },
      },
    });

    const res = await request(app)
      .post('/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', 't=1,v1=abc')
      .send('{}');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: true });

    const updatedTxn = await Transaction.findOne({
      gatewayReferenceId: 'pi_test_charge_update_123',
    });
    expect(updatedTxn?.gatewayFee).toBe(3.2);
  });
});

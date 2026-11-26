import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../../src/app';
import { Category } from '../../src/app/modules/category/category.model';
import { LeadStatus } from '../../src/app/modules/lead/lead.constant';
import { Lead } from '../../src/app/modules/lead/lead.model';
import { UserRole } from '../../src/app/modules/user/user.constant';
import { authHeader } from '../helpers/auth.helper';
import { createTestUser } from '../helpers/user.helper';

const categoryBody = {
  name: 'Solar',
  description: 'Photovoltaic installation',
  creditCost: 12,
};

describe('Category API', () => {
  it('lets an admin manage categories and hides a deleted one', async () => {
    const { token: userToken } = await createTestUser({
      email: 'provider@example.com',
      role: UserRole.Provider,
    });
    const { token: adminToken } = await createTestUser({
      email: 'admin@example.com',
      role: UserRole.Admin,
    });

    const publicList = await request(app).get('/api/v1/categories');
    expect(publicList.status).toBe(200);
    expect(publicList.body.data).toEqual([]);

    const missingToken = await request(app)
      .post('/api/v1/categories/create')
      .send(categoryBody);
    expect(missingToken.status).toBe(401);

    const forbidden = await request(app)
      .post('/api/v1/categories/create')
      .set('Authorization', authHeader(userToken))
      .send(categoryBody);
    expect(forbidden.status).toBe(403);

    const invalidCost = await request(app)
      .post('/api/v1/categories/create')
      .set('Authorization', authHeader(adminToken))
      .send({ ...categoryBody, creditCost: 1.5 });
    expect(invalidCost.status).toBe(400);
    expect(invalidCost.body.success).toBe(false);
    expect(invalidCost.body.errorMessages).toBeDefined();

    const created = await request(app)
      .post('/api/v1/categories/create')
      .set('Authorization', authHeader(adminToken))
      .send(categoryBody);
    expect(created.status).toBe(201);
    expect(created.body.message).toBe('Category created successfully');
    expect(created.body.data.creditCost).toBe(12);

    const duplicate = await request(app)
      .post('/api/v1/categories/create')
      .set('Authorization', authHeader(adminToken))
      .send({ ...categoryBody, name: 'solar' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.message).toBe('Category already exists');

    const one = await request(app).get(
      `/api/v1/categories/${created.body.data._id}`,
    );
    expect(one.status).toBe(200);
    expect(one.body.data.name).toBe('Solar');
    expect(one.body.data.totalLeads).toBe(0);

    const listed = await request(app).get('/api/v1/categories?searchTerm=sol');
    expect(listed.status).toBe(200);
    expect(listed.body.data).toHaveLength(1);
    expect(listed.body.data[0].totalLeads).toBe(0);
    expect(listed.body.pagination.total).toBe(1);

    const updated = await request(app)
      .patch(`/api/v1/categories/${created.body.data._id}`)
      .set('Authorization', authHeader(adminToken))
      .send({ creditCost: 20 });
    expect(updated.status).toBe(200);
    expect(updated.body.data.creditCost).toBe(20);

    const userDelete = await request(app)
      .delete(`/api/v1/categories/${created.body.data._id}`)
      .set('Authorization', authHeader(userToken));
    expect(userDelete.status).toBe(403);

    const deleted = await request(app)
      .delete(`/api/v1/categories/${created.body.data._id}`)
      .set('Authorization', authHeader(adminToken));
    expect(deleted.status).toBe(200);

    const stored = await Category.findById(created.body.data._id);
    expect(stored?.isDeleted).toBe(true);

    const hidden = await request(app).get(
      `/api/v1/categories/${created.body.data._id}`,
    );
    expect(hidden.status).toBe(404);
    expect(hidden.body.message).toBe('Category not found');

    const reused = await request(app)
      .post('/api/v1/categories/create')
      .set('Authorization', authHeader(adminToken))
      .send(categoryBody);
    expect(reused.status).toBe(201);
  });

  it('caches the first page when no query params are passed and invalidates on mutations', async () => {
    const { token: adminToken } = await createTestUser({
      email: 'admin2@example.com',
      role: UserRole.Admin,
    });

    const createRes = await request(app)
      .post('/api/v1/categories/create')
      .set('Authorization', authHeader(adminToken))
      .send({
        name: 'Plumbing',
        description: 'Plumbing services',
        creditCost: 10,
      });
    expect(createRes.status).toBe(201);
    const plumbingId = createRes.body.data._id;

    // First request: populates Redis cache
    const firstGet = await request(app).get('/api/v1/categories');
    expect(firstGet.status).toBe(200);
    expect(firstGet.body.data).toHaveLength(1);
    expect(firstGet.body.data[0].name).toBe('Plumbing');

    // Directly insert into MongoDB bypassing category service to verify cache is served
    await Category.create({
      name: 'Electrical',
      description: 'Electrical wiring',
      creditCost: 15,
    });

    // Default GET should return cached list (still 1 item)
    const cachedGet = await request(app).get('/api/v1/categories');
    expect(cachedGet.status).toBe(200);
    expect(cachedGet.body.data).toHaveLength(1);

    // GET with page 1 explicitly should also hit the cache
    const page1Get = await request(app).get('/api/v1/categories?page=1');
    expect(page1Get.status).toBe(200);
    expect(page1Get.body.data).toHaveLength(1);

    // GET with searchTerm bypasses cache and sees database state
    const queryGet = await request(app).get(
      '/api/v1/categories?searchTerm=Electrical',
    );
    expect(queryGet.status).toBe(200);
    expect(queryGet.body.data).toHaveLength(1);
    expect(queryGet.body.data[0].name).toBe('Electrical');

    // Add an accepted lead for Plumbing
    await Lead.create({
      category: plumbingId,
      title: 'Fix pipe leak',
      description: 'Kitchen sink pipe is leaking',
      address: 'Via Roma 10, Milano',
      location: { type: 'Point', coordinates: [9.19, 45.464] },
      budgetRange: { minimum: 50, maximum: 200 },
      timeline: 'ASAP',
      client: {
        name: 'Mario Rossi',
        email: 'mario@example.com',
        phone: { countryCode: '+39', number: '3331234567' },
        address: 'Via Roma 10, Milano',
      },
      status: LeadStatus.Accepted,
    });

    // Updating a category invalidates cache
    const updateRes = await request(app)
      .patch(`/api/v1/categories/${plumbingId}`)
      .set('Authorization', authHeader(adminToken))
      .send({ creditCost: 18 });
    expect(updateRes.status).toBe(200);

    // Fresh GET now reads from DB (returns both Plumbing and Electrical)
    const refreshedGet = await request(app).get('/api/v1/categories');
    expect(refreshedGet.status).toBe(200);
    expect(refreshedGet.body.data).toHaveLength(2);

    const plumbingCategory = refreshedGet.body.data.find(
      (c: { _id: string }) => c._id === plumbingId,
    );
    expect(plumbingCategory.totalLeads).toBe(1);

    const electricalCategory = refreshedGet.body.data.find(
      (c: { name: string }) => c.name === 'Electrical',
    );
    expect(electricalCategory.totalLeads).toBe(0);

    // getCategoryById also returns totalLeads
    const plumbingDetail = await request(app).get(
      `/api/v1/categories/${plumbingId}`,
    );
    expect(plumbingDetail.status).toBe(200);
    expect(plumbingDetail.body.data.totalLeads).toBe(1);
  });
});
